use crate::board_ops::next_card_code_tx;
use crate::llm;
use crate::local_parser::parse_local_tasks;
use crate::models::{
    DocumentSummary, DraftTask, ImportConfirmResult, ImportResult, Settings,
};
use crate::parsers::{
    normalize_draft, parse_date_from_text, parse_document_file, parse_flexible_date, parse_ics_tasks,
    parse_time_flexible,
};
use crate::recurrence::expand_repeat_dates;
use crate::timer_ops::{create_instance_tx, log_activity};
use crate::util::*;
use anyhow::{anyhow, bail, Result};
use chrono::{DateTime, Datelike, Local, NaiveDate, Utc};
use rusqlite::{params, Connection};
use std::path::Path;

pub const REPEAT_HORIZON_DAYS: i64 = 14;

fn local_fallback_date(now: DateTime<Utc>) -> NaiveDate {
    now.with_timezone(&Local).date_naive()
}

fn is_ics(filename: &str, mime: &str) -> bool {
    filename.to_lowercase().ends_with(".ics")
        || filename.to_lowercase().ends_with(".ical")
        || mime == "text/calendar"
}

pub fn save_document(
    conn: &Connection,
    filename: &str,
    mime: &str,
    raw_text: &str,
    tasks: &[DraftTask],
) -> Result<DocumentSummary> {
    let created_at = now_iso();
    let parsed_json = serde_json::to_string(tasks)?;
    conn.execute(
        "INSERT INTO documents(filename, mime, raw_text, parsed_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![filename, mime, raw_text, parsed_json, created_at],
    )?;
    Ok(DocumentSummary {
        id: conn.last_insert_rowid(),
        filename: filename.to_string(),
        mime: mime.to_string(),
        created_at,
        draft_count: tasks.len() as i64,
    })
}

pub fn documents_list(conn: &Connection) -> Result<Vec<DocumentSummary>> {
    let mut stmt = conn.prepare(
        "SELECT id, filename, mime, created_at, parsed_json FROM documents ORDER BY id DESC LIMIT 100",
    )?;
    let rows = stmt
        .query_map([], |row| {
            let parsed_json: Option<String> = row.get(4)?;
            let count = parsed_json
                .as_deref()
                .and_then(|text| serde_json::from_str::<Vec<DraftTask>>(text).ok())
                .map(|tasks| tasks.len() as i64)
                .unwrap_or(0);
            Ok(DocumentSummary {
                id: row.get(0)?,
                filename: row.get(1)?,
                mime: row.get(2)?,
                created_at: row.get(3)?,
                draft_count: count,
            })
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// 读取并解析文件，得到草稿任务。优先使用 LLM（若已配置），失败时回退到本地规则。
pub async fn analyze_document(
    path: &Path,
    settings: &Settings,
    now: DateTime<Utc>,
) -> Result<(crate::parsers::ParsedDocument, Vec<DraftTask>, bool, Vec<String>)> {
    let filename = path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| anyhow!("文件名无效"))?
        .to_string();
    let parsed = parse_document_file(path)?;
    let mut warnings: Vec<String> = Vec::new();
    let fallback = local_fallback_date(now);
    let mut used_llm = false;
    let mut tasks: Vec<DraftTask>;

    if is_ics(&filename, &parsed.mime) {
        let (ics_tasks, ics_warnings) = parse_ics_tasks(&parsed.raw_text, fallback);
        tasks = ics_tasks;
        warnings.extend(ics_warnings);
    } else {
        let (local_tasks, local_warnings) = parse_local_tasks(&parsed.raw_text, &filename, now);
        warnings.extend(local_warnings);
        let llm_configured = !settings.llm_api_key.trim().is_empty()
            && !settings.llm_base_url.trim().is_empty()
            && !settings.llm_model.trim().is_empty();
        if llm_configured {
            match llm::extract_tasks(settings, &filename, &parsed.raw_text, now).await {
                Ok(llm_tasks) if !llm_tasks.is_empty() => {
                    // LLM 成功后不再需要本地规则的“没识别出任务”警告
                    warnings.retain(|warning| !warning.contains("本地规则没有识别出"));
                    tasks = llm_tasks;
                    used_llm = true;
                }
                Ok(_) => {
                    warnings.push("LLM 没有解析出任务，已回退到本地规则。".into());
                    tasks = local_tasks;
                }
                Err(error) => {
                    warnings.push(format!("LLM 解析失败，已回退到本地规则：{error}"));
                    tasks = local_tasks;
                }
            }
        } else {
            tasks = local_tasks;
            if !tasks.is_empty() {
                warnings.retain(|warning| !warning.contains("本地规则没有识别出"));
            }
        }
        tasks = tasks
            .into_iter()
            .take(80)
            .map(|task| normalize_draft(task, fallback))
            .collect();
    }

    // ICS 也做一次统一裁剪
    tasks = tasks
        .into_iter()
        .take(80)
        .map(|task| normalize_draft(task, fallback))
        .collect();
    Ok((parsed, tasks, used_llm, warnings))
}

pub fn confirm_import(
    conn: &mut Connection,
    doc_id: Option<i64>,
    tasks: Vec<DraftTask>,
    now: DateTime<Utc>,
) -> Result<ImportConfirmResult> {
    if tasks.is_empty() {
        bail!("至少需要确认一条任务");
    }
    if let Some(doc_id) = doc_id {
        let exists: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM documents WHERE id = ?1)",
            params![doc_id],
            |row| row.get(0),
        )?;
        if !exists {
            bail!("来源文档不存在");
        }
    }
    let fallback = local_fallback_date(now);
    let today_business = business_date_at(now);
    let tx = conn.transaction()?;
    let mut card_ids = Vec::new();
    let mut instance_count = 0i64;
    let mut skipped = 0i64;

    for raw_task in tasks.into_iter().take(200) {
        let title = raw_task.title.trim().to_string();
        let date = parse_flexible_date(&raw_task.date, fallback.year())
            .or_else(|| parse_date_from_text(&raw_task.date, fallback.year()));
        let start_valid = parse_time_flexible(&raw_task.start).is_some();
        let (Some(date), true) = (date, start_valid) else {
            skipped += 1;
            continue;
        };
        if title.is_empty() {
            skipped += 1;
            continue;
        }
        let normalized = normalize_draft(
            DraftTask {
                title: title.clone(),
                date: date.format("%Y-%m-%d").to_string(),
                start: raw_task.start.clone(),
                ..raw_task
            },
            fallback,
        );
        let planned = normalized.planned_minutes.clamp(1, 24 * 60);
        let planned_seconds = planned * 60;
        let code = next_card_code_tx(&tx)?;
        let todo_max: f64 = tx.query_row(
            "SELECT COALESCE(MAX(sort_order), 0) FROM kanban_cards WHERE status = 'todo' AND deleted_at IS NULL",
            [],
            |row| row.get(0),
        )?;
        let now_text = fmt_utc(now);
        tx.execute(
            "INSERT INTO kanban_cards(code, title, status, assignee, sort_order, planned_seconds, effective_seconds,
                    priority, notes, source_doc_id, created_at, updated_at)
             VALUES (?1, ?2, 'todo', '我', ?3, ?4, 0, ?5, ?6, ?7, ?8, ?8)",
            params![
                code,
                normalized.title,
                todo_max + 1024.0,
                planned_seconds,
                normalized.priority,
                normalized.notes,
                doc_id,
                now_text
            ],
        )?;
        let card_id = tx.last_insert_rowid();
        log_activity(
            &tx,
            card_id,
            "imported",
            serde_json::json!({"docId": doc_id, "repeat": normalized.repeat, "plannedMinutes": planned}),
            now,
        )?;

        let window_start = date.max(today_business);
        let occurrences = expand_repeat_dates(
            normalized.repeat.as_deref(),
            date,
            window_start,
            REPEAT_HORIZON_DAYS,
        );
        if occurrences.is_empty() && normalized.repeat.is_none() {
            skipped += 1;
        }
        let mut first_instance: Option<i64> = None;
        for occurrence in occurrences {
            let start = local_datetime_to_utc(
                &occurrence.format("%Y-%m-%d").to_string(),
                &normalized.start,
            )?;
            if start <= now {
                skipped += 1;
                continue;
            }
            let end = start + chrono::Duration::seconds(planned_seconds);
            let instance_date = business_date_string(start);
            let instance_id = create_instance_tx(
                &tx,
                card_id,
                &instance_date,
                start,
                end,
                planned_seconds,
                "pending",
                now,
            )?;
            if first_instance.is_none() {
                first_instance = Some(instance_id);
            }
            instance_count += 1;
        }
        if let Some(instance_id) = first_instance {
            tx.execute(
                "UPDATE kanban_cards SET instance_id = ?1 WHERE id = ?2",
                params![instance_id, card_id],
            )?;
        }
        card_ids.push(card_id);
    }
    if card_ids.is_empty() {
        bail!("没有可导入的有效任务，请检查标题、日期和开始时间");
    }
    tx.commit()?;
    Ok(ImportConfirmResult {
        card_ids,
        instance_count,
        skipped,
    })
}

/// 将解析后的草稿与解析方式、警告一起包装成 ImportResult。
pub fn finish_import_result(
    conn: &Connection,
    filename: &str,
    mime: &str,
    raw_text: &str,
    tasks: Vec<DraftTask>,
    used_llm: bool,
    warnings: Vec<String>,
) -> Result<ImportResult> {
    let doc = save_document(conn, filename, mime, raw_text, &tasks)?;
    Ok(ImportResult {
        doc,
        tasks,
        used_llm,
        warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrate;
    use chrono::TimeZone;
    use rusqlite::Connection;

    fn memory_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrate(&conn).unwrap();
        conn
    }

    fn draft(title: &str, date: &str, start: &str, minutes: i64, repeat: Option<&str>) -> DraftTask {
        DraftTask {
            id: String::new(),
            title: title.into(),
            date: date.into(),
            start: start.into(),
            end: String::new(),
            planned_minutes: minutes,
            repeat: repeat.map(str::to_string),
            priority: "normal".into(),
            confidence: "high".into(),
            notes: "".into(),
            source_line: None,
        }
    }

    #[test]
    fn confirm_creates_card_and_fourteen_day_instances() {
        let mut conn = memory_db();
        let now = Local.with_ymd_and_hms(2026, 12, 23, 20, 0, 0).single().unwrap().with_timezone(&Utc);
        conn.execute(
            "INSERT INTO documents(filename, mime, raw_text, parsed_json, created_at) VALUES ('plan.md','text/markdown','x','[]', ?1)",
            params![fmt_utc(now)],
        )
        .unwrap();
        let doc_id = conn.last_insert_rowid();
        let result = confirm_import(
            &mut conn,
            Some(doc_id),
            vec![draft("背单词", "2026-12-24", "08:00", 40, Some("FREQ=DAILY"))],
            now,
        )
        .unwrap();
        assert_eq!(result.card_ids.len(), 1);
        assert_eq!(result.instance_count, 14);
        assert_eq!(result.skipped, 0);
        let card: (String, i64, Option<i64>) = conn
            .query_row(
                "SELECT code, planned_seconds, source_doc_id FROM kanban_cards WHERE id = ?1",
                params![result.card_ids[0]],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert!(card.0.starts_with("ROOT-"));
        assert_eq!(card.1, 2400);
        assert_eq!(card.2, Some(doc_id));
        let instances: i64 = conn
            .query_row("SELECT COUNT(*) FROM task_instances WHERE card_id = ?1", params![result.card_ids[0]], |row| row.get(0))
            .unwrap();
        assert_eq!(instances, 14);
    }

    #[test]
    fn past_single_task_still_creates_card_but_skips_instance() {
        let mut conn = memory_db();
        let now = Local.with_ymd_and_hms(2026, 12, 23, 20, 0, 0).single().unwrap().with_timezone(&Utc);
        let result = confirm_import(
            &mut conn,
            None,
            vec![draft("过期任务", "2026-12-22", "08:00", 30, None)],
            now,
        )
        .unwrap();
        assert_eq!(result.card_ids.len(), 1);
        assert_eq!(result.instance_count, 0);
        assert_eq!(result.skipped, 1);
    }
}
