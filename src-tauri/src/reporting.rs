use crate::models::{ReportListItem, ReportPayload, ReportTask, ReportTotals};
use crate::util::*;
use anyhow::{anyhow, Result};
use chrono::{DateTime, Duration, Local, NaiveDate, NaiveTime, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::BTreeSet;

pub fn build_report_payload(conn: &Connection, date: &str, now: DateTime<Utc>) -> Result<ReportPayload> {
    let _ = parse_local_date(date)?;
    let mut stmt = conn.prepare(
        "SELECT ti.id, ti.card_id, c.code, c.title, ti.state, ti.planned_seconds, ti.effective_seconds, ti.start_at, ti.end_at
         FROM task_instances ti
         JOIN kanban_cards c ON c.id = ti.card_id
         WHERE ti.instance_date = ?1 AND c.deleted_at IS NULL
         ORDER BY ti.start_at ASC, ti.id ASC",
    )?;
    let tasks = stmt
        .query_map(params![date], |row| {
            Ok(ReportTask {
                instance_id: row.get(0)?,
                card_id: Some(row.get(1)?),
                code: row.get(2)?,
                title: row.get(3)?,
                state: row.get(4)?,
                planned_seconds: row.get(5)?,
                effective_seconds: row.get(6)?,
                start_at: row.get(7)?,
                end_at: row.get(8)?,
            })
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    let totals = compute_totals(&tasks);
    Ok(ReportPayload {
        date: date.to_string(),
        generated_at: fmt_utc(now),
        totals,
        tasks,
    })
}

pub fn compute_totals(tasks: &[ReportTask]) -> ReportTotals {
    let mut totals = ReportTotals {
        total_count: tasks.len() as i64,
        ..Default::default()
    };
    for task in tasks {
        totals.planned_seconds += task.planned_seconds;
        totals.effective_seconds += task.effective_seconds;
        match task.state.as_str() {
            "done" => totals.completed_count += 1,
            "missed" => totals.missed_count += 1,
            "running" | "paused" => totals.partial_count += 1,
            "pending" => {
                if task.effective_seconds > 0 {
                    totals.partial_count += 1;
                } else {
                    totals.pending_count += 1;
                }
            }
            _ => {}
        }
    }
    totals.autonomy_rate = if totals.planned_seconds > 0 {
        totals.effective_seconds as f64 / totals.planned_seconds as f64 * 100.0
    } else {
        0.0
    };
    totals.completion_rate = if totals.total_count > 0 {
        totals.completed_count as f64 / totals.total_count as f64 * 100.0
    } else {
        0.0
    };
    totals
}

pub fn get_report(conn: &Connection, date: &str) -> Result<Option<ReportPayload>> {
    let _ = parse_local_date(date)?;
    let payload: Option<String> = conn
        .query_row("SELECT payload_json FROM reports WHERE date = ?1", params![date], |row| row.get(0))
        .optional()?;
    match payload {
        Some(text) => {
            let parsed = serde_json::from_str::<ReportPayload>(&text)
                .map_err(|err| anyhow!("日报快照损坏：{err}"))?;
            Ok(Some(parsed))
        }
        None => Ok(None),
    }
}

pub fn insert_report(conn: &Connection, payload: &ReportPayload) -> Result<bool> {
    let changed = conn.execute(
        "INSERT OR IGNORE INTO reports(date, payload_json, generated_at) VALUES (?1, ?2, ?3)",
        params![payload.date, serde_json::to_string(payload)?, payload.generated_at],
    )?;
    Ok(changed > 0)
}

/// 生成某业务日的日报快照；如果已经存在则原样保留，返回 None。
pub fn generate_report(conn: &mut Connection, date: &str, now: DateTime<Utc>) -> Result<Option<ReportPayload>> {
    let tx = conn.transaction()?;
    let exists: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM reports WHERE date = ?1)",
        params![date],
        |row| row.get(0),
    )?;
    if exists {
        return Ok(None);
    }
    let payload = build_report_payload(&tx, date, now)?;
    tx.execute(
        "INSERT INTO reports(date, payload_json, generated_at) VALUES (?1, ?2, ?3)",
        params![date, serde_json::to_string(&payload)?, payload.generated_at],
    )?;
    tx.commit()?;
    Ok(Some(payload))
}

pub fn last_report_date(conn: &Connection) -> Result<Option<NaiveDate>> {
    let value: Option<String> = conn
        .query_row("SELECT MAX(date) FROM reports", [], |row| row.get(0))
        .optional()?
        .flatten();
    match value {
        Some(date) => Ok(Some(parse_local_date(&date)?)),
        None => Ok(None),
    }
}

fn earliest_data_date(conn: &Connection) -> Result<Option<NaiveDate>> {
    let instance_min: Option<String> = conn
        .query_row(
            "SELECT MIN(ti.instance_date) FROM task_instances ti
             JOIN kanban_cards c ON c.id = ti.card_id WHERE c.deleted_at IS NULL",
            [],
            |row| row.get(0),
        )
        .optional()?
        .flatten();
    match instance_min {
        Some(value) => Ok(Some(parse_local_date(&value)?)),
        None => Ok(None),
    }
}

/// 启动补生成时，找出需要补齐的日期（截止到昨天业务日）。
pub fn missing_dates_to_backfill(conn: &Connection, now: DateTime<Utc>) -> Result<Vec<String>> {
    let today = business_date_at(now);
    let yesterday = today - Duration::days(1);
    let latest = last_report_date(conn)?;
    let raw_start = match latest {
        Some(last) => last + Duration::days(1),
        None => match earliest_data_date(conn)? {
            Some(earliest) => earliest,
            None => return Ok(vec![]),
        },
    };
    let floor = today - Duration::days(30);
    let start = raw_start.max(floor);
    let mut dates = Vec::new();
    let mut cursor = start;
    while cursor <= yesterday {
        let date = date_string(cursor);
        let exists: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM reports WHERE date = ?1)",
            params![date],
            |row| row.get(0),
        )?;
        if !exists {
            dates.push(date);
        }
        cursor += Duration::days(1);
    }
    Ok(dates)
}

pub fn list_reports(conn: &Connection, days: i64, now: DateTime<Utc>) -> Result<Vec<ReportListItem>> {
    let days = days.clamp(1, 90);
    let end = business_date_at(now);
    let start = end - Duration::days(days - 1);
    let mut stmt = conn.prepare(
        "SELECT date, payload_json, generated_at FROM reports
         WHERE date >= ?1 AND date <= ?2 ORDER BY date ASC",
    )?;
    let rows = stmt
        .query_map(params![date_string(start), date_string(end)], |row| {
            let date: String = row.get(0)?;
            let payload: String = row.get(1)?;
            let generated_at: String = row.get(2)?;
            Ok((date, payload, generated_at))
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    let mut result = Vec::new();
    for (date, payload, generated_at) in rows {
        let parsed: ReportPayload = serde_json::from_str(&payload)?;
        result.push(ReportListItem {
            date,
            generated_at,
            totals: parsed.totals,
        });
    }
    Ok(result)
}

/// 判断此刻是否到了生成当前业务日日报的时刻。
pub fn current_report_is_due(now: DateTime<Utc>, report_time: &str) -> bool {
    let local = now.with_timezone(&Local);
    let report_time = parse_report_time(report_time);
    let four = NaiveTime::from_hms_opt(4, 0, 0).expect("valid 04:00");
    local.time() >= report_time || local.time() < four
}

/// 日报生成任务的单次扫描。返回本次新生成的日报；已有快照不会变化。
pub fn run_report_job(
    conn: &mut Connection,
    now: DateTime<Utc>,
    report_time: &str,
    startup_backfill: bool,
) -> Result<Vec<ReportPayload>> {
    let mut generated = Vec::new();
    if startup_backfill {
        for date in missing_dates_to_backfill(conn, now)? {
            if let Some(payload) = generate_report(conn, &date, now)? {
                generated.push(payload);
            }
        }
    }
    if current_report_is_due(now, report_time) {
        let today = business_date_string(now);
        let exists: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM reports WHERE date = ?1)",
            params![today],
            |row| row.get(0),
        )?;
        if !exists {
            if let Some(payload) = generate_report(conn, &today, now)? {
                generated.push(payload);
            }
        }
    }
    Ok(generated)
}

/// 为示例数据准备一条假的日期范围（仅用于 seed_demo，不影响真实任务）。
pub fn dates_for_demo(days: i64, now: DateTime<Utc>) -> Vec<String> {
    let end = business_date_at(now) - Duration::days(1);
    let mut dates = BTreeSet::new();
    for offset in 1..=days {
        dates.insert(date_string(end - Duration::days(days - offset)));
    }
    dates.into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrate;
    use crate::util::fmt_utc;
    use rusqlite::Connection;

    fn memory_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrate(&conn).unwrap();
        conn
    }

    fn seed_fixture(conn: &Connection, date: &str) {
        conn.execute(
            "INSERT INTO kanban_cards(id, code, title, status, planned_seconds, effective_seconds, sort_order, created_at, updated_at)
             VALUES (1, 'ROOT-1', '背单词', 'done', 2400, 1800, 1, ?1, ?1)",
            params![fmt_utc(Utc::now())],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO kanban_cards(id, code, title, status, planned_seconds, effective_seconds, sort_order, created_at, updated_at)
             VALUES (2, 'ROOT-2', '数学', 'todo', 3600, 1200, 2, ?1, ?1)",
            params![fmt_utc(Utc::now())],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO task_instances(id, card_id, instance_date, start_at, end_at, state, planned_seconds, effective_seconds, created_at)
             VALUES (1, 1, ?1, ?2, ?2, 'done', 2400, 1800, ?2),
                    (2, 2, ?1, ?2, ?2, 'paused', 3600, 1200, ?2),
                    (3, 2, ?1, ?2, ?2, 'pending', 1800, 0, ?2)",
            params![date, fmt_utc(Utc::now())],
        )
        .unwrap();
    }

    #[test]
    fn report_snapshot_is_immutable_and_totals_are_right() {
        let mut conn = memory_db();
        let date = "2026-12-20";
        seed_fixture(&conn, date);
        let payload = generate_report(&mut conn, date, Utc::now()).unwrap().unwrap();
        assert_eq!(payload.totals.total_count, 3);
        assert_eq!(payload.totals.completed_count, 1);
        assert_eq!(payload.totals.partial_count, 1);
        assert_eq!(payload.totals.pending_count, 1);
        assert_eq!(payload.totals.planned_seconds, 7800);
        assert_eq!(payload.totals.effective_seconds, 3000);
        // 生成之后编辑任务不应改变历史快照
        conn.execute("UPDATE task_instances SET effective_seconds = 9999 WHERE id = 1", []).unwrap();
        conn.execute("DELETE FROM task_instances WHERE id = 3", []).unwrap();
        let second = generate_report(&mut conn, date, Utc::now()).unwrap();
        assert!(second.is_none());
        let stored = get_report(&conn, date).unwrap().unwrap();
        assert_eq!(stored.totals.planned_seconds, 7800);
        assert_eq!(stored.totals.effective_seconds, 3000);
    }

    #[test]
    fn due_time_matches_daily_report_phase() {
        let local = Local;
        use chrono::TimeZone;
        let before = local.with_ymd_and_hms(2026, 12, 23, 23, 59, 49).unwrap().with_timezone(&Utc);
        let due = local.with_ymd_and_hms(2026, 12, 23, 23, 59, 50).unwrap().with_timezone(&Utc);
        let after_midnight = local.with_ymd_and_hms(2026, 12, 24, 0, 30, 0).unwrap().with_timezone(&Utc);
        let daytime = local.with_ymd_and_hms(2026, 12, 24, 10, 0, 0).unwrap().with_timezone(&Utc);
        assert!(!current_report_is_due(before, "23:59:50"));
        assert!(current_report_is_due(due, "23:59:50"));
        assert!(current_report_is_due(after_midnight, "23:59:50"));
        assert!(!current_report_is_due(daytime, "23:59:50"));
    }
}
