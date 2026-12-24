use crate::db::{get_card, get_setting, set_setting, CARD_SELECT};
use crate::models::{
    BoardCreateInput, BoardData, BoardFilter, BoardMoveInput, BoardUpdateInput, KanbanCard,
    ScheduleInstance, TimerConflict,
};
use crate::timer_ops::{
    complete_active_for_card_tx, create_instance_tx, ensure_done_instance_tx, log_activity,
    pause_active_for_card_tx, start_card_tx,
};
use crate::util::*;
use anyhow::{anyhow, bail, Result};
use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, Transaction};
use std::collections::HashSet;

pub const VALID_STATUSES: [&str; 4] = ["backlog", "todo", "doing", "done"];
pub const VALID_PRIORITIES: [&str; 3] = ["low", "normal", "high"];

#[derive(Debug, Clone, Default)]
pub struct BoardMoveOutcome {
    pub card_id: i64,
    pub conflict: Option<TimerConflict>,
    pub started: bool,
    pub just_completed: bool,
    pub completed_title: Option<String>,
    pub from_status: String,
    pub to_status: String,
}

fn validate_status(status: &str) -> Result<()> {
    if !VALID_STATUSES.contains(&status) {
        bail!("未知的看板列：{status}");
    }
    Ok(())
}

fn validate_priority(priority: &str) -> Result<()> {
    if !VALID_PRIORITIES.contains(&priority) {
        bail!("未知的优先级：{priority}");
    }
    Ok(())
}

fn column_max_sort(conn: &Connection, status: &str) -> Result<f64> {
    Ok(conn.query_row(
        "SELECT COALESCE(MAX(sort_order), 0) FROM kanban_cards WHERE status = ?1 AND deleted_at IS NULL",
        params![status],
        |row| row.get(0),
    )?)
}

pub fn next_card_code_tx(tx: &Transaction<'_>) -> Result<String> {
    let prefix = get_setting(tx, "card.prefix")
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "ROOT".to_string());
    let current = get_setting(tx, "card_counter")
        .and_then(|value| value.parse::<i64>().ok())
        .unwrap_or(0);
    let next = current + 1;
    set_setting(tx, "card_counter", &next.to_string())?;
    Ok(format!("{prefix}-{next}"))
}

fn fetch_cards(conn: &Connection) -> Result<Vec<KanbanCard>> {
    let mut stmt = conn.prepare(&format!(
        "{CARD_SELECT} WHERE c.deleted_at IS NULL ORDER BY c.sort_order ASC, c.id ASC"
    ))?;
    let cards = stmt
        .query_map([], crate::db::map_card)?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(cards)
}

pub fn list_cards(conn: &Connection, filter: Option<&BoardFilter>, now: DateTime<Utc>) -> Result<BoardData> {
    let mut cards = fetch_cards(conn)?;
    if let Some(filter) = filter {
        if let Some(status) = filter.status.as_deref().filter(|value| !value.is_empty()) {
            validate_status(status)?;
            cards.retain(|card| card.status == status);
        }
        if let Some(source_doc_id) = filter.source_doc_id {
            cards.retain(|card| card.source_doc_id == Some(source_doc_id));
        }
        if filter.timed.as_deref() == Some("recorded") {
            cards.retain(|card| card.effective_seconds > 0);
        } else if filter.timed.as_deref() == Some("running") {
            let active = crate::timer_ops::get_active(conn)?;
            let active_card = active.map(|item| item.card_id);
            cards.retain(|card| Some(card.id) == active_card);
        }
        if filter.today_only == Some(true) {
            let today = business_date_string(now);
            let mut stmt = conn.prepare(
                "SELECT DISTINCT ti.card_id FROM task_instances ti
                 JOIN kanban_cards c ON c.id = ti.card_id
                 WHERE ti.instance_date = ?1 AND c.deleted_at IS NULL",
            )?;
            let ids: HashSet<i64> = stmt
                .query_map(params![today], |row| row.get(0))?
                .collect::<std::result::Result<HashSet<_>, _>>()?;
            cards.retain(|card| ids.contains(&card.id));
        }
    }
    let mut data = BoardData {
        backlog: vec![],
        todo: vec![],
        doing: vec![],
        done: vec![],
    };
    for card in cards {
        match card.status.as_str() {
            "backlog" => data.backlog.push(card),
            "todo" => data.todo.push(card),
            "doing" => data.doing.push(card),
            "done" => data.done.push(card),
            _ => {}
        }
    }
    Ok(data)
}

pub fn create_card(conn: &mut Connection, input: &BoardCreateInput) -> Result<KanbanCard> {
    let now = Utc::now();
    let title = input.title.trim();
    if title.is_empty() {
        bail!("任务标题不能为空");
    }
    if title.chars().count() > 200 {
        bail!("任务标题不能超过 200 个字符");
    }
    validate_status(&input.status)?;
    let planned = input.planned_seconds.unwrap_or(1500).clamp(60, 24 * 3600);
    let priority = input.priority.clone().unwrap_or_else(|| "normal".into());
    validate_priority(&priority)?;
    let assignee = input
        .assignee
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("我")
        .chars()
        .take(24)
        .collect::<String>();
    let notes = input.notes.clone().unwrap_or_default().trim().chars().take(4000).collect::<String>();

    let tx = conn.transaction()?;
    let code = next_card_code_tx(&tx)?;
    let auto_start = input.status == "doing";
    let initial_status = if auto_start { "todo" } else { input.status.as_str() };
    let sort_order = column_max_sort(&tx, initial_status)? + 1024.0;
    let now_iso = fmt_utc(now);
    let completed_at = if input.status == "done" { Some(now_iso.clone()) } else { None };
    tx.execute(
        "INSERT INTO kanban_cards(code, title, status, assignee, sort_order, planned_seconds, effective_seconds,
                priority, notes, created_at, updated_at, completed_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8, ?9, ?9, ?10)",
        params![
            code,
            title,
            initial_status,
            assignee,
            sort_order,
            planned,
            priority,
            notes,
            now_iso,
            completed_at
        ],
    )?;
    let card_id = tx.last_insert_rowid();
    log_activity(&tx, card_id, "created", serde_json::json!({"status": input.status, "plannedSeconds": planned}), now)?;

    if input.status != "done" {
        match (input.planned_date.as_deref(), input.planned_start.as_deref()) {
            (Some(date), Some(time)) if !date.trim().is_empty() || !time.trim().is_empty() => {
                let date = date.trim();
                let time = time.trim();
                if date.is_empty() || time.is_empty() {
                    bail!("设置日程提醒需要同时填写日期和开始时间");
                }
                let start = local_datetime_to_utc(date, time)?;
                if start <= now {
                    bail!("提醒时间需要晚于当前时间");
                }
                let end = start + chrono::Duration::seconds(planned);
                let instance_id = create_instance_tx(
                    &tx,
                    card_id,
                    &business_date_string(start),
                    start,
                    end,
                    planned,
                    "pending",
                    now,
                )?;
                tx.execute(
                    "UPDATE kanban_cards SET instance_id = ?1 WHERE id = ?2",
                    params![instance_id, card_id],
                )?;
            }
            (Some(date), None) | (None, Some(date)) if !date.trim().is_empty() => {
                bail!("设置日程提醒需要同时填写日期和开始时间");
            }
            _ => {}
        }
    }

    if auto_start {
        let outcome = start_card_tx(&tx, card_id, false, now)?;
        if let Some(conflict) = outcome.conflict {
            return Err(anyhow!(
                "「{}」正在专注中，请先暂停后再新建进行中任务",
                conflict.card_title
            ));
        }
    }
    tx.commit()?;
    get_card(conn, card_id)
}

pub fn update_card(conn: &mut Connection, input: &BoardUpdateInput) -> Result<KanbanCard> {
    let now = Utc::now();
    let existing = get_card(conn, input.id)?;
    let tx = conn.transaction()?;
    let mut title = existing.title.clone();
    let mut planned = existing.planned_seconds;
    let mut assignee = existing.assignee.clone();
    let mut priority = existing.priority.clone();
    let mut notes = existing.notes.clone();
    let mut subtask_done = existing.subtask_done;
    let mut subtask_total = existing.subtask_total;
    let mut changed = Vec::new();

    if let Some(value) = input.title.as_deref() {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            bail!("任务标题不能为空");
        }
        if trimmed.chars().count() > 200 {
            bail!("任务标题不能超过 200 个字符");
        }
        if trimmed != title {
            title = trimmed.to_string();
            changed.push("title");
        }
    }
    if let Some(value) = input.planned_seconds {
        let value = value.clamp(60, 24 * 3600);
        if value != planned {
            planned = value;
            changed.push("plannedSeconds");
        }
    }
    if let Some(value) = input.assignee.as_deref() {
        let trimmed = value.trim();
        if !trimmed.is_empty() && trimmed != assignee {
            assignee = trimmed.chars().take(24).collect();
            changed.push("assignee");
        }
    }
    if let Some(value) = input.priority.as_deref() {
        validate_priority(value)?;
        if value != priority {
            priority = value.to_string();
            changed.push("priority");
        }
    }
    if let Some(value) = input.notes.as_deref() {
        let trimmed = value.trim().chars().take(4000).collect::<String>();
        if trimmed != notes {
            notes = trimmed;
            changed.push("notes");
        }
    }
    if let Some(value) = input.subtask_total {
        if value < 0 {
            bail!("子任务总数不能为负数");
        }
        subtask_total = value;
        changed.push("subtaskTotal");
    }
    if let Some(value) = input.subtask_done {
        if value < 0 {
            bail!("已完成子任务数不能为负数");
        }
        subtask_done = value;
        changed.push("subtaskDone");
    }
    if subtask_done > subtask_total {
        if input.subtask_total.is_some() {
            subtask_done = subtask_total;
        } else {
            subtask_total = subtask_done;
        }
    }
    let update_instances = planned != existing.planned_seconds;
    tx.execute(
        "UPDATE kanban_cards SET title = ?1, planned_seconds = ?2, assignee = ?3, priority = ?4,
                notes = ?5, subtask_done = ?6, subtask_total = ?7, updated_at = ?8 WHERE id = ?9",
        params![
            title,
            planned,
            assignee,
            priority,
            notes,
            subtask_done,
            subtask_total,
            fmt_utc(now),
            input.id
        ],
    )?;
    if update_instances {
        tx.execute(
            "UPDATE task_instances SET planned_seconds = ?1
             WHERE card_id = ?2 AND state IN ('pending','paused','running')",
            params![planned, input.id],
        )?;
    }
    log_activity(
        &tx,
        input.id,
        "updated",
        serde_json::json!({"fields": changed, "plannedSeconds": planned}),
        now,
    )?;
    tx.commit()?;
    get_card(conn, input.id)
}

/// 将卡片移动到目标列的目标位置，并为该列重新写 sort_order（1000、2000、…）。
fn place_card_in_column_tx(
    tx: &Transaction<'_>,
    card_id: i64,
    to_status: &str,
    to_index: i64,
    now: DateTime<Utc>,
) -> Result<()> {
    validate_status(to_status)?;
    let mut ids: Vec<i64> = {
        let mut stmt = tx.prepare(
            "SELECT id FROM kanban_cards
             WHERE status = ?1 AND deleted_at IS NULL AND id != ?2
             ORDER BY sort_order ASC, id ASC",
        )?;
        let rows = stmt
            .query_map(params![to_status, card_id], |row| row.get(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        rows
    };
    let index = if to_index < 0 {
        0
    } else {
        (to_index as usize).min(ids.len())
    };
    ids.insert(index, card_id);
    for (position, id) in ids.iter().enumerate() {
        let sort_order = (position as f64 + 1.0) * 1000.0;
        if *id == card_id {
            tx.execute(
                "UPDATE kanban_cards
                 SET status = ?1, sort_order = ?2, updated_at = ?3,
                     completed_at = CASE WHEN ?1 = 'done' THEN COALESCE(completed_at, ?3) ELSE NULL END
                 WHERE id = ?4",
                params![to_status, sort_order, fmt_utc(now), id],
            )?;
        } else {
            tx.execute(
                "UPDATE kanban_cards SET sort_order = ?1 WHERE id = ?2",
                params![sort_order, id],
            )?;
        }
    }
    Ok(())
}

pub fn move_card(conn: &mut Connection, input: &BoardMoveInput) -> Result<BoardMoveOutcome> {
    validate_status(&input.to_status)?;
    let now = Utc::now();
    let tx = conn.transaction()?;
    let card = get_card(&tx, input.id)?;
    let from_status = card.status.clone();
    let mut outcome = BoardMoveOutcome {
        card_id: input.id,
        from_status: from_status.clone(),
        to_status: input.to_status.clone(),
        ..Default::default()
    };

    if from_status == input.to_status {
        place_card_in_column_tx(&tx, input.id, &input.to_status, input.to_index, now)?;
        tx.commit()?;
        return Ok(outcome);
    }

    match input.to_status.as_str() {
        "done" => {
            let completed = complete_active_for_card_tx(&tx, input.id, now)?;
            if completed.is_none() {
                ensure_done_instance_tx(&tx, input.id, card.planned_seconds, now, true)?;
            }
            place_card_in_column_tx(&tx, input.id, "done", input.to_index, now)?;
            log_activity(
                &tx,
                input.id,
                "move",
                serde_json::json!({"from": from_status, "to": "done", "toIndex": input.to_index}),
                now,
            )?;
            outcome.just_completed = true;
            outcome.completed_title = Some(card.title.clone());
        }
        "doing" => {
            let start_timer = input.start_timer.unwrap_or(true);
            if start_timer {
                let start = start_card_tx(&tx, input.id, input.switch_running.unwrap_or(false), now)?;
                if let Some(conflict) = start.conflict {
                    outcome.conflict = Some(conflict);
                    return Ok(outcome);
                }
                outcome.started = start.started;
            } else {
                crate::timer_ops::enforce_single_doing_tx(&tx, input.id, now)?;
            }
            place_card_in_column_tx(&tx, input.id, "doing", input.to_index, now)?;
            log_activity(
                &tx,
                input.id,
                "move",
                serde_json::json!({"from": from_status, "to": "doing", "toIndex": input.to_index, "started": outcome.started}),
                now,
            )?;
        }
        other => {
            if from_status == "doing" {
                pause_active_for_card_tx(&tx, input.id, now, "drag_out_of_doing")?;
            }
            place_card_in_column_tx(&tx, input.id, other, input.to_index, now)?;
            log_activity(
                &tx,
                input.id,
                "move",
                serde_json::json!({"from": from_status, "to": other, "toIndex": input.to_index}),
                now,
            )?;
        }
    }
    tx.commit()?;
    Ok(outcome)
}

pub fn complete_card(conn: &mut Connection, card_id: i64) -> Result<BoardMoveOutcome> {
    let card = get_card(conn, card_id)?;
    if card.status == "done" {
        return Ok(BoardMoveOutcome {
            card_id,
            from_status: "done".into(),
            to_status: "done".into(),
            ..Default::default()
        });
    }
    let done_len: i64 = conn.query_row(
        "SELECT COUNT(*) FROM kanban_cards WHERE status = 'done' AND deleted_at IS NULL",
        [],
        |row| row.get(0),
    )?;
    move_card(
        conn,
        &BoardMoveInput {
            id: card_id,
            to_status: "done".into(),
            to_index: done_len,
            start_timer: Some(false),
            switch_running: Some(false),
        },
    )
}

pub fn delete_card(conn: &mut Connection, card_id: i64) -> Result<()> {
    let card = get_card(conn, card_id)?;
    if let Some(active) = crate::timer_ops::get_active(conn)? {
        if active.card_id == card_id {
            bail!("「{}」正在计时中，请先结束当前计时再删除", card.title);
        }
    }
    let now = Utc::now();
    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE kanban_cards SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2",
        params![fmt_utc(now), card_id],
    )?;
    log_activity(&tx, card_id, "deleted", serde_json::json!({}), now)?;
    tx.commit()?;
    Ok(())
}

pub fn clear_done(conn: &mut Connection) -> Result<i64> {
    let now = Utc::now();
    let tx = conn.transaction()?;
    let ids: Vec<i64> = {
        let mut stmt = tx.prepare("SELECT id FROM kanban_cards WHERE status = 'done' AND deleted_at IS NULL")?;
        let rows = stmt
            .query_map([], |row| row.get(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        rows
    };
    for id in &ids {
        tx.execute(
            "UPDATE kanban_cards SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2",
            params![fmt_utc(now), id],
        )?;
        log_activity(&tx, *id, "cleared_done", serde_json::json!({}), now)?;
    }
    tx.commit()?;
    Ok(ids.len() as i64)
}

pub fn sort_status(conn: &mut Connection, status: &str) -> Result<()> {
    validate_status(status)?;
    let tx = conn.transaction()?;
    let ids: Vec<i64> = {
        let mut stmt = tx.prepare(
            "SELECT id FROM kanban_cards WHERE status = ?1 AND deleted_at IS NULL
             ORDER BY updated_at DESC, id DESC",
        )?;
        let rows = stmt
            .query_map(params![status], |row| row.get(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        rows
    };
    for (position, id) in ids.iter().enumerate() {
        tx.execute(
            "UPDATE kanban_cards SET sort_order = ?1 WHERE id = ?2",
            params![(position as f64 + 1.0) * 1000.0, id],
        )?;
    }
    tx.commit()?;
    Ok(())
}

pub fn card_instances(conn: &Connection, card_id: i64) -> Result<Vec<ScheduleInstance>> {
    let _ = get_card(conn, card_id)?;
    let mut stmt = conn.prepare(
        "SELECT id, card_id, instance_date, start_at, end_at, state, planned_seconds, effective_seconds, remind_flags
         FROM task_instances WHERE card_id = ?1 ORDER BY start_at ASC, id ASC LIMIT 100",
    )?;
    let rows = stmt
        .query_map(params![card_id], |row| {
            Ok(ScheduleInstance {
                id: row.get(0)?,
                card_id: row.get(1)?,
                instance_date: row.get(2)?,
                start_at: row.get(3)?,
                end_at: row.get(4)?,
                state: row.get(5)?,
                planned_seconds: row.get(6)?,
                effective_seconds: row.get(7)?,
                remind_flags: row.get(8)?,
            })
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(rows)
}
