use crate::models::{TimerActive, TimerConflict, TimerState, TimerToday};
use crate::util::*;
use anyhow::{anyhow, bail, Result};
use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde_json::json;

pub const FLAG_PRE: i64 = 1;
pub const FLAG_START: i64 = 2;
pub const FLAG_END: i64 = 4;
pub const FLAG_STRONG: i64 = 8;
pub const FLAG_LATE: i64 = 16;
pub const FOCUS_FLAGS: i64 = FLAG_PRE | FLAG_START | FLAG_STRONG;

#[derive(Debug, Clone)]
pub struct ActiveSession {
    pub session_id: i64,
    pub instance_id: i64,
    pub state: String,
    pub effective_seconds: i64,
    pub active_since: Option<DateTime<Utc>>,
    pub started_at: String,
    pub pause_log: String,
    pub card_id: i64,
    pub instance_date: String,
    pub planned_seconds: i64,
    pub instance_state: String,
    pub card_code: String,
    pub card_title: String,
    pub card_status: String,
}

impl ActiveSession {
    pub fn effective_live(&self, now: DateTime<Utc>) -> i64 {
        if self.state == "running" {
            if let Some(since) = self.active_since {
                return self.effective_seconds + seconds_between(since, now);
            }
        }
        self.effective_seconds
    }

    pub fn conflict(&self) -> TimerConflict {
        TimerConflict {
            card_id: self.card_id,
            card_title: self.card_title.clone(),
            card_code: self.card_code.clone(),
            instance_id: self.instance_id,
            state: self.state.clone(),
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct StartOutcome {
    pub conflict: Option<TimerConflict>,
    pub started: bool,
    pub resumed: bool,
    pub already_running: bool,
    pub card_id: i64,
    pub instance_id: i64,
}

#[derive(Debug, Clone)]
pub struct CompleteOutcome {
    pub card_id: i64,
    pub card_code: String,
    pub card_title: String,
    pub instance_id: i64,
    pub planned_seconds: i64,
    pub effective_seconds: i64,
    pub rolled_seconds: i64,
}

#[derive(Debug, Clone)]
pub struct IdlePauseOutcome {
    pub card_id: i64,
    pub card_title: String,
    pub effective_seconds: i64,
    pub planned_seconds: i64,
    pub idle_seconds: i64,
}

#[derive(Debug, Clone)]
struct InstanceInfo {
    id: i64,
    card_id: i64,
    state: String,
    instance_date: String,
    planned_seconds: i64,
    card_planned_seconds: i64,
    card_title: String,
    card_code: String,
}

pub fn get_active(conn: &Connection) -> Result<Option<ActiveSession>> {
    let mut stmt = conn.prepare(
        "SELECT s.id, s.instance_id, s.state, s.effective_seconds, s.active_since, s.started_at, s.pause_log,
                ti.card_id, ti.instance_date, ti.planned_seconds, ti.state, c.code, c.title, c.status
         FROM sessions s
         JOIN task_instances ti ON ti.id = s.instance_id
         JOIN kanban_cards c ON c.id = ti.card_id
         WHERE s.ended_at IS NULL AND s.state IN ('running','paused') AND c.deleted_at IS NULL
         ORDER BY s.id DESC LIMIT 1",
    )?;
    let row = stmt
        .query_row([], |row| {
            Ok(ActiveSession {
                session_id: row.get(0)?,
                instance_id: row.get(1)?,
                state: row.get(2)?,
                effective_seconds: row.get(3)?,
                active_since: row
                    .get::<_, Option<String>>(4)?
                    .and_then(|value| parse_utc(&value)),
                started_at: row.get(5)?,
                pause_log: row.get(6)?,
                card_id: row.get(7)?,
                instance_date: row.get(8)?,
                planned_seconds: row.get(9)?,
                instance_state: row.get(10)?,
                card_code: row.get(11)?,
                card_title: row.get(12)?,
                card_status: row.get(13)?,
            })
        })
        .optional()?;
    Ok(row)
}

fn fetch_instance(conn: &Connection, instance_id: i64) -> Result<InstanceInfo> {
    let info = conn
        .query_row(
            "SELECT ti.id, ti.card_id, ti.state, ti.instance_date, ti.planned_seconds,
                    c.planned_seconds, c.title, c.code
             FROM task_instances ti
             JOIN kanban_cards c ON c.id = ti.card_id
             WHERE ti.id = ?1 AND c.deleted_at IS NULL",
            params![instance_id],
            |row| {
                Ok(InstanceInfo {
                    id: row.get(0)?,
                    card_id: row.get(1)?,
                    state: row.get(2)?,
                    instance_date: row.get(3)?,
                    planned_seconds: row.get(4)?,
                    card_planned_seconds: row.get(5)?,
                    card_title: row.get(6)?,
                    card_code: row.get(7)?,
                })
            },
        )
        .optional()?;
    info.ok_or_else(|| anyhow!("这个日程不存在或所属任务已删除"))
}

fn append_log(current: &str, entry: serde_json::Value) -> String {
    let mut value: serde_json::Value = serde_json::from_str(current).unwrap_or_else(|_| json!([]));
    if let Some(array) = value.as_array_mut() {
        array.push(entry);
        value.to_string()
    } else {
        json!([entry]).to_string()
    }
}

pub fn log_activity(conn: &Connection, card_id: i64, action: &str, detail: serde_json::Value, now: DateTime<Utc>) -> Result<()> {
    conn.execute(
        "INSERT INTO card_activity(card_id, action, detail_json, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![card_id, action, detail.to_string(), fmt_utc(now)],
    )?;
    Ok(())
}

fn refresh_card_effective(conn: &Connection, card_id: i64) -> Result<()> {
    conn.execute(
        "UPDATE kanban_cards
         SET effective_seconds = COALESCE((SELECT SUM(effective_seconds) FROM task_instances WHERE card_id = ?1), 0)
         WHERE id = ?1",
        params![card_id],
    )?;
    Ok(())
}

fn column_max_sort(conn: &Connection, status: &str) -> Result<f64> {
    let value: f64 = conn.query_row(
        "SELECT COALESCE(MAX(sort_order), 0) FROM kanban_cards WHERE status = ?1 AND deleted_at IS NULL",
        params![status],
        |row| row.get(0),
    )?;
    Ok(value)
}

/// 同一时间只允许一张卡片处于「进行中」。这里把其它 doing 卡片退回待办。
pub fn enforce_single_doing_tx(tx: &Transaction<'_>, keep_card_id: i64, now: DateTime<Utc>) -> Result<()> {
    let mut stmt = tx.prepare(
        "SELECT id FROM kanban_cards WHERE status = 'doing' AND deleted_at IS NULL AND id != ?1",
    )?;
    let other_ids: Vec<i64> = stmt
        .query_map(params![keep_card_id], |row| row.get(0))?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    drop(stmt);
    for card_id in other_ids {
        let max = column_max_sort(tx, "todo")?;
        tx.execute(
            "UPDATE kanban_cards SET status = 'todo', sort_order = ?1, updated_at = ?2 WHERE id = ?3",
            params![max + 1024.0, fmt_utc(now), card_id],
        )?;
        log_activity(
            tx,
            card_id,
            "demoted_from_doing",
            json!({"reason": "single_focus", "keptCardId": keep_card_id}),
            now,
        )?;
    }
    Ok(())
}

pub fn set_card_doing_tx(tx: &Transaction<'_>, card_id: i64, now: DateTime<Utc>) -> Result<()> {
    enforce_single_doing_tx(tx, card_id, now)?;
    let status: String = tx.query_row(
        "SELECT status FROM kanban_cards WHERE id = ?1 AND deleted_at IS NULL",
        params![card_id],
        |row| row.get(0),
    )?;
    if status != "doing" {
        let max: f64 = tx.query_row(
            "SELECT COALESCE(MAX(sort_order), 0) FROM kanban_cards WHERE deleted_at IS NULL",
            [],
            |row| row.get(0),
        )?;
        tx.execute(
            "UPDATE kanban_cards SET status = 'doing', completed_at = NULL, updated_at = ?1, sort_order = ?2
             WHERE id = ?3",
            params![fmt_utc(now), max + 1024.0, card_id],
        )?;
    } else {
        tx.execute(
            "UPDATE kanban_cards SET completed_at = NULL WHERE id = ?1",
            params![card_id],
        )?;
    }
    Ok(())
}

pub fn create_instance_tx(
    tx: &Transaction<'_>,
    card_id: i64,
    instance_date: &str,
    start_at: DateTime<Utc>,
    end_at: DateTime<Utc>,
    planned_seconds: i64,
    state: &str,
    now: DateTime<Utc>,
) -> Result<i64> {
    tx.execute(
        "INSERT INTO task_instances(card_id, instance_date, start_at, end_at, state, planned_seconds, effective_seconds, remind_flags, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, 0, ?7)",
        params![
            card_id,
            instance_date,
            fmt_utc(start_at),
            fmt_utc(end_at),
            state,
            planned_seconds,
            fmt_utc(now)
        ],
    )?;
    Ok(tx.last_insert_rowid())
}

fn create_ad_hoc_instance_tx(
    tx: &Transaction<'_>,
    card_id: i64,
    planned_seconds: i64,
    now: DateTime<Utc>,
) -> Result<i64> {
    let start = now;
    let end = now + chrono::Duration::seconds(planned_seconds.max(60));
    create_instance_tx(
        tx,
        card_id,
        &business_date_string(now),
        start,
        end,
        planned_seconds.max(60),
        "pending",
        now,
    )
}

fn close_session_tx(
    tx: &Transaction<'_>,
    active: &ActiveSession,
    now: DateTime<Utc>,
    reason: &str,
) -> Result<()> {
    if active.state == "running" {
        let delta = active
            .active_since
            .map(|since| seconds_between(since, now))
            .unwrap_or(0);
        let effective = active.effective_seconds + delta;
        let log = append_log(
            &active.pause_log,
            json!({"type": "paused", "reason": reason, "at": fmt_utc(now)}),
        );
        tx.execute(
            "UPDATE sessions SET effective_seconds = ?1, state = 'paused', active_since = NULL,
                    ended_at = ?2, heartbeat_at = ?2, pause_log = ?3 WHERE id = ?4",
            params![effective, fmt_utc(now), log, active.session_id],
        )?;
        tx.execute(
            "UPDATE task_instances SET effective_seconds = effective_seconds + ?1, state = 'paused' WHERE id = ?2",
            params![delta, active.instance_id],
        )?;
        refresh_card_effective(tx, active.card_id)?;
    } else {
        let log = append_log(
            &active.pause_log,
            json!({"type": "closed", "reason": reason, "at": fmt_utc(now)}),
        );
        tx.execute(
            "UPDATE sessions SET ended_at = ?1, heartbeat_at = ?1, pause_log = ?2 WHERE id = ?3",
            params![fmt_utc(now), log, active.session_id],
        )?;
        tx.execute(
            "UPDATE task_instances SET state = 'paused' WHERE id = ?1",
            params![active.instance_id],
        )?;
    }
    Ok(())
}

fn close_all_open_except_tx(
    tx: &Transaction<'_>,
    instance_id: Option<i64>,
    now: DateTime<Utc>,
    reason: &str,
) -> Result<()> {
    loop {
        let active = get_active(tx)?;
        let Some(active) = active else { break };
        if let Some(keep) = instance_id {
            if active.instance_id == keep {
                break;
            }
        }
        close_session_tx(tx, &active, now, reason)?;
    }
    Ok(())
}

fn start_target_tx(
    tx: &Transaction<'_>,
    target: &InstanceInfo,
    switch_running: bool,
    now: DateTime<Utc>,
) -> Result<StartOutcome> {
    if target.state == "done" {
        bail!("这个日程已经完成啦");
    }

    if let Some(active) = get_active(tx)? {
        if active.instance_id == target.id {
            if active.state == "running" {
                return Ok(StartOutcome {
                    started: true,
                    already_running: true,
                    card_id: target.card_id,
                    instance_id: target.id,
                    ..Default::default()
                });
            }
            // 恢复已暂停的同一会话
            let log = append_log(
                &active.pause_log,
                json!({"type": "resumed", "at": fmt_utc(now)}),
            );
            tx.execute(
                "UPDATE sessions SET state = 'running', active_since = ?1, heartbeat_at = ?1, pause_log = ?2 WHERE id = ?3",
                params![fmt_utc(now), log, active.session_id],
            )?;
            tx.execute(
                "UPDATE task_instances SET state = 'running', remind_flags = remind_flags | ?1 WHERE id = ?2",
                params![FOCUS_FLAGS, target.id],
            )?;
            set_card_doing_tx(tx, target.card_id, now)?;
            log_activity(
                tx,
                target.card_id,
                "focus_resume",
                json!({"instanceId": target.id, "sessionId": active.session_id}),
                now,
            )?;
            return Ok(StartOutcome {
                started: true,
                resumed: true,
                card_id: target.card_id,
                instance_id: target.id,
                ..Default::default()
            });
        }
        if active.state == "running" && !switch_running {
            return Ok(StartOutcome {
                conflict: Some(active.conflict()),
                card_id: target.card_id,
                instance_id: target.id,
                ..Default::default()
            });
        }
        close_session_tx(tx, &active, now, "switch")?;
    }

    // 清理任何残留的 opened session
    close_all_open_except_tx(tx, None, now, "cleanup")?;

    tx.execute(
        "INSERT INTO sessions(instance_id, started_at, active_since, heartbeat_at, effective_seconds, pause_log, state, manual, created_at)
         VALUES (?1, ?2, ?2, ?2, 0, '[]', 'running', 0, ?2)",
        params![target.id, fmt_utc(now)],
    )?;
    let session_id = tx.last_insert_rowid();
    tx.execute(
        "UPDATE task_instances SET state = 'running', remind_flags = remind_flags | ?1 WHERE id = ?2",
        params![FOCUS_FLAGS, target.id],
    )?;
    set_card_doing_tx(tx, target.card_id, now)?;
    log_activity(
        tx,
        target.card_id,
        "focus_start",
        json!({"instanceId": target.id, "sessionId": session_id}),
        now,
    )?;
    Ok(StartOutcome {
        started: true,
        card_id: target.card_id,
        instance_id: target.id,
        ..Default::default()
    })
}

pub fn start_instance_tx(
    tx: &Transaction<'_>,
    instance_id: i64,
    switch_running: bool,
    now: DateTime<Utc>,
) -> Result<StartOutcome> {
    let info = fetch_instance(tx, instance_id)?;
    start_target_tx(tx, &info, switch_running, now)
}

pub fn start_card_tx(
    tx: &Transaction<'_>,
    card_id: i64,
    switch_running: bool,
    now: DateTime<Utc>,
) -> Result<StartOutcome> {
    let card: (i64, i64, String, String) = tx
        .query_row(
            "SELECT planned_seconds, id, title, code FROM kanban_cards WHERE id = ?1 AND deleted_at IS NULL",
            params![card_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .optional()?
        .ok_or_else(|| anyhow!("任务卡片不存在或已删除"))?;
    let planned = card.0.max(60);
    let active = get_active(tx)?;
    if let Some(active) = active.as_ref() {
        if active.card_id == card_id {
            let info = fetch_instance(tx, active.instance_id)?;
            return start_target_tx(tx, &info, switch_running, now);
        }
    }
    let today = business_date_string(now);
    let paused: Option<i64> = tx
        .query_row(
            "SELECT id FROM task_instances WHERE card_id = ?1 AND instance_date = ?2 AND state = 'paused' ORDER BY id DESC LIMIT 1",
            params![card_id, today],
            |row| row.get(0),
        )
        .optional()?;
    let pending: Option<i64> = tx
        .query_row(
            "SELECT id FROM task_instances WHERE card_id = ?1 AND instance_date = ?2 AND state = 'pending' ORDER BY start_at ASC, id ASC LIMIT 1",
            params![card_id, today],
            |row| row.get(0),
        )
        .optional()?;
    let target_id = if let Some(id) = paused {
        id
    } else if let Some(id) = pending {
        id
    } else {
        create_ad_hoc_instance_tx(tx, card_id, planned, now)?
    };
    let info = fetch_instance(tx, target_id)?;
    start_target_tx(tx, &info, switch_running, now)
}

pub fn start_instance(conn: &mut Connection, instance_id: i64, switch_running: bool) -> Result<StartOutcome> {
    let now = Utc::now();
    let tx = conn.transaction()?;
    let outcome = start_instance_tx(&tx, instance_id, switch_running, now)?;
    if outcome.conflict.is_none() {
        tx.commit()?;
    }
    Ok(outcome)
}

pub fn start_card(conn: &mut Connection, card_id: i64, switch_running: bool) -> Result<StartOutcome> {
    let now = Utc::now();
    let tx = conn.transaction()?;
    let outcome = start_card_tx(&tx, card_id, switch_running, now)?;
    if outcome.conflict.is_none() {
        tx.commit()?;
    }
    Ok(outcome)
}

pub fn pause_active(conn: &mut Connection) -> Result<bool> {
    let now = Utc::now();
    let tx = conn.transaction()?;
    let Some(active) = get_active(&tx)? else {
        bail!("当前没有正在计时的任务");
    };
    if active.state != "running" {
        return Ok(false);
    }
    let delta = active
        .active_since
        .map(|since| seconds_between(since, now))
        .unwrap_or(0);
    let effective = active.effective_seconds + delta;
    let log = append_log(
        &active.pause_log,
        json!({"type": "manual_pause", "at": fmt_utc(now)}),
    );
    tx.execute(
        "UPDATE sessions SET effective_seconds = ?1, state = 'paused', active_since = NULL,
                heartbeat_at = ?2, pause_log = ?3 WHERE id = ?4",
        params![effective, fmt_utc(now), log, active.session_id],
    )?;
    tx.execute(
        "UPDATE task_instances SET effective_seconds = effective_seconds + ?1, state = 'paused' WHERE id = ?2",
        params![delta, active.instance_id],
    )?;
    refresh_card_effective(&tx, active.card_id)?;
    log_activity(&tx, active.card_id, "timer_pause", json!({"sessionId": active.session_id}), now)?;
    tx.commit()?;
    Ok(true)
}

pub fn resume_active(conn: &mut Connection) -> Result<bool> {
    let now = Utc::now();
    let tx = conn.transaction()?;
    let Some(active) = get_active(&tx)? else {
        bail!("当前没有可以继续的任务");
    };
    if active.state == "running" {
        return Ok(false);
    }
    let log = append_log(
        &active.pause_log,
        json!({"type": "resumed", "at": fmt_utc(now)}),
    );
    tx.execute(
        "UPDATE sessions SET state = 'running', active_since = ?1, heartbeat_at = ?1, pause_log = ?2 WHERE id = ?3",
        params![fmt_utc(now), log, active.session_id],
    )?;
    tx.execute(
        "UPDATE task_instances SET state = 'running', remind_flags = remind_flags | ?1 WHERE id = ?2",
        params![FOCUS_FLAGS, active.instance_id],
    )?;
    set_card_doing_tx(&tx, active.card_id, now)?;
    log_activity(&tx, active.card_id, "timer_resume", json!({"sessionId": active.session_id}), now)?;
    tx.commit()?;
    Ok(true)
}

fn complete_active_inner(
    tx: &Transaction<'_>,
    active: &ActiveSession,
    now: DateTime<Utc>,
) -> Result<CompleteOutcome> {
    let delta = if active.state == "running" {
        active
            .active_since
            .map(|since| seconds_between(since, now))
            .unwrap_or(0)
    } else {
        0
    };
    let effective = active.effective_seconds + delta;
    let log = append_log(
        &active.pause_log,
        json!({"type": "completed", "at": fmt_utc(now)}),
    );
    tx.execute(
        "UPDATE sessions SET effective_seconds = ?1, state = 'done', active_since = NULL,
                ended_at = ?2, heartbeat_at = ?2, pause_log = ?3 WHERE id = ?4",
        params![effective, fmt_utc(now), log, active.session_id],
    )?;
    tx.execute(
        "UPDATE task_instances SET effective_seconds = effective_seconds + ?1, state = 'done' WHERE id = ?2",
        params![delta, active.instance_id],
    )?;
    refresh_card_effective(tx, active.card_id)?;
    let max_done: f64 = tx.query_row(
        "SELECT COALESCE(MAX(sort_order), 0) FROM kanban_cards WHERE status = 'done' AND deleted_at IS NULL",
        [],
        |row| row.get(0),
    )?;
    tx.execute(
        "UPDATE kanban_cards SET status = 'done', completed_at = ?1, updated_at = ?1, sort_order = ?2 WHERE id = ?3",
        params![fmt_utc(now), max_done + 1024.0, active.card_id],
    )?;
    log_activity(
        tx,
        active.card_id,
        "focus_complete",
        json!({"instanceId": active.instance_id, "sessionId": active.session_id, "effectiveSeconds": effective}),
        now,
    )?;
    Ok(CompleteOutcome {
        card_id: active.card_id,
        card_code: active.card_code.clone(),
        card_title: active.card_title.clone(),
        instance_id: active.instance_id,
        planned_seconds: active.planned_seconds,
        effective_seconds: effective,
        rolled_seconds: delta,
    })
}

pub fn complete_active(conn: &mut Connection) -> Result<CompleteOutcome> {
    let now = Utc::now();
    let tx = conn.transaction()?;
    let active = get_active(&tx)?.ok_or_else(|| anyhow!("当前没有正在计时的任务"))?;
    let outcome = complete_active_inner(&tx, &active, now)?;
    tx.commit()?;
    Ok(outcome)
}

pub fn complete_active_for_card_tx(
    tx: &Transaction<'_>,
    card_id: i64,
    now: DateTime<Utc>,
) -> Result<Option<CompleteOutcome>> {
    let Some(active) = get_active(tx)? else {
        return Ok(None);
    };
    if active.card_id != card_id {
        return Ok(None);
    }
    Ok(Some(complete_active_inner(tx, &active, now)?))
}

/// 将 active session 暂停（但不关闭），不移除暂停状态。主要用于把卡片拖出进行中。
pub fn pause_active_for_card_tx(
    tx: &Transaction<'_>,
    card_id: i64,
    now: DateTime<Utc>,
    reason: &str,
) -> Result<bool> {
    let Some(active) = get_active(tx)? else {
        return Ok(false);
    };
    if active.card_id != card_id || active.state != "running" {
        return Ok(false);
    }
    let delta = active
        .active_since
        .map(|since| seconds_between(since, now))
        .unwrap_or(0);
    let effective = active.effective_seconds + delta;
    let log = append_log(
        &active.pause_log,
        json!({"type": "paused", "reason": reason, "at": fmt_utc(now)}),
    );
    tx.execute(
        "UPDATE sessions SET effective_seconds = ?1, state = 'paused', active_since = NULL,
                heartbeat_at = ?2, pause_log = ?3 WHERE id = ?4",
        params![effective, fmt_utc(now), log, active.session_id],
    )?;
    tx.execute(
        "UPDATE task_instances SET effective_seconds = effective_seconds + ?1, state = 'paused' WHERE id = ?2",
        params![delta, active.instance_id],
    )?;
    refresh_card_effective(tx, active.card_id)?;
    log_activity(tx, active.card_id, "timer_pause", json!({"reason": reason}), now)?;
    Ok(true)
}

/// 把一个卡片标记为完成，但不涉及计时器；如果今天还没有任何非完成实例，则补一个当日实例。
pub fn ensure_done_instance_tx(
    tx: &Transaction<'_>,
    card_id: i64,
    planned_seconds: i64,
    now: DateTime<Utc>,
    create_if_missing: bool,
) -> Result<()> {
    let today = business_date_string(now);
    let open: Option<i64> = tx
        .query_row(
            "SELECT id FROM task_instances
             WHERE card_id = ?1 AND instance_date = ?2 AND state != 'done'
             ORDER BY id DESC LIMIT 1",
            params![card_id, today],
            |row| row.get(0),
        )
        .optional()?;
    if let Some(id) = open {
        tx.execute("UPDATE task_instances SET state = 'done' WHERE id = ?1", params![id])?;
        return Ok(());
    }
    if create_if_missing {
        let exists_today: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM task_instances WHERE card_id = ?1 AND instance_date = ?2 AND state = 'done')",
            params![card_id, today],
            |row| row.get(0),
        )?;
        if !exists_today {
            let planned = planned_seconds.max(60);
            create_instance_tx(
                tx,
                card_id,
                &today,
                now,
                now + chrono::Duration::seconds(planned),
                planned,
                "done",
                now,
            )?;
        }
    }
    Ok(())
}

pub fn heartbeat(conn: &mut Connection, now: DateTime<Utc>) -> Result<i64> {
    let tx = conn.transaction()?;
    let Some(active) = get_active(&tx)? else {
        return Ok(0);
    };
    if active.state != "running" {
        return Ok(0);
    }
    let Some(since) = active.active_since else {
        return Ok(0);
    };
    let delta = seconds_between(since, now);
    if delta <= 0 {
        return Ok(0);
    }
    tx.execute(
        "UPDATE sessions SET effective_seconds = effective_seconds + ?1, active_since = ?2, heartbeat_at = ?2 WHERE id = ?3",
        params![delta, fmt_utc(now), active.session_id],
    )?;
    tx.execute(
        "UPDATE task_instances SET effective_seconds = effective_seconds + ?1 WHERE id = ?2",
        params![delta, active.instance_id],
    )?;
    refresh_card_effective(&tx, active.card_id)?;
    tx.commit()?;
    Ok(delta)
}

/// 应用退出前，把当前 running 的秒数落盘（保留 running 状态；下次启动恢复为 paused）。
pub fn checkpoint(conn: &mut Connection) -> Result<i64> {
    heartbeat(conn, Utc::now())
}

pub fn auto_pause_idle(
    conn: &mut Connection,
    now: DateTime<Utc>,
    idle_seconds: i64,
    threshold_seconds: i64,
) -> Result<Option<IdlePauseOutcome>> {
    let tx = conn.transaction()?;
    let Some(active) = get_active(&tx)? else {
        return Ok(None);
    };
    if active.state != "running" {
        return Ok(None);
    }
    let Some(since) = active.active_since else {
        return Ok(None);
    };
    let elapsed = seconds_between(since, now);
    if elapsed <= 0 {
        return Ok(None);
    }
    let excess = (idle_seconds - threshold_seconds).max(0);
    let roll = (elapsed - excess).max(0);
    let effective = active.effective_seconds + roll;
    let log = append_log(
        &active.pause_log,
        json!({
            "type": "idle_pause",
            "idleSeconds": idle_seconds,
            "thresholdSeconds": threshold_seconds,
            "deductedSeconds": elapsed - roll,
            "at": fmt_utc(now)
        }),
    );
    tx.execute(
        "UPDATE sessions SET effective_seconds = ?1, state = 'paused', active_since = NULL,
                heartbeat_at = ?2, pause_log = ?3 WHERE id = ?4",
        params![effective, fmt_utc(now), log, active.session_id],
    )?;
    tx.execute(
        "UPDATE task_instances SET effective_seconds = effective_seconds + ?1, state = 'paused' WHERE id = ?2",
        params![roll, active.instance_id],
    )?;
    refresh_card_effective(&tx, active.card_id)?;
    log_activity(
        &tx,
        active.card_id,
        "idle_pause",
        json!({"idleSeconds": idle_seconds, "deductedSeconds": elapsed - roll}),
        now,
    )?;
    tx.commit()?;
    Ok(Some(IdlePauseOutcome {
        card_id: active.card_id,
        card_title: active.card_title,
        effective_seconds: effective,
        planned_seconds: active.planned_seconds,
        idle_seconds,
    }))
}

pub fn add_manual(conn: &mut Connection, card_id: i64, minutes: i64, note: &str) -> Result<()> {
    if minutes <= 0 || minutes > 24 * 60 {
        bail!("补录时长需要在 1 分钟到 24 小时之间");
    }
    let now = Utc::now();
    let tx = conn.transaction()?;
    let planned: i64 = tx
        .query_row(
            "SELECT planned_seconds FROM kanban_cards WHERE id = ?1 AND deleted_at IS NULL",
            params![card_id],
            |row| row.get(0),
        )
        .optional()?
        .ok_or_else(|| anyhow!("任务卡片不存在或已删除"))?;
    let today = business_date_string(now);
    let existing: Option<i64> = tx
        .query_row(
            "SELECT ti.id FROM task_instances ti
             WHERE ti.card_id = ?1 AND ti.instance_date = ?2
             ORDER BY CASE WHEN ti.state IN ('running','paused') THEN 0 ELSE 1 END, ti.id DESC LIMIT 1",
            params![card_id, today],
            |row| row.get(0),
        )
        .optional()?;
    let instance_id = if let Some(id) = existing {
        id
    } else {
        let planned = planned.max(60);
        let id = create_instance_tx(
            &tx,
            card_id,
            &today,
            now,
            now + chrono::Duration::seconds(planned),
            planned,
            "paused",
            now,
        )?;
        // 纯补录不参与实时提醒，避免一条没有计时会话的 paused 实例在稍后触发结束前提醒。
        tx.execute(
            "UPDATE task_instances SET remind_flags = 31 WHERE id = ?1",
            params![id],
        )?;
        id
    };
    let seconds = minutes * 60;
    tx.execute(
        "INSERT INTO sessions(instance_id, started_at, ended_at, effective_seconds, pause_log, state, manual, note, created_at)
         VALUES (?1, ?2, ?2, ?3, '[]', 'done', 1, ?4, ?2)",
        params![instance_id, fmt_utc(now), seconds, note.trim()],
    )?;
    tx.execute(
        "UPDATE task_instances SET effective_seconds = effective_seconds + ?1 WHERE id = ?2",
        params![seconds, instance_id],
    )?;
    refresh_card_effective(&tx, card_id)?;
    log_activity(
        &tx,
        card_id,
        "manual_add",
        json!({"minutes": minutes, "note": note.trim(), "instanceId": instance_id}),
        now,
    )?;
    tx.commit()?;
    Ok(())
}

pub fn build_timer_state(conn: &Connection, now: DateTime<Utc>) -> Result<TimerState> {
    let active = get_active(conn)?;
    let active_dto = active.as_ref().map(|active| TimerActive {
        session_id: active.session_id,
        instance_id: active.instance_id,
        card_id: active.card_id,
        card_code: active.card_code.clone(),
        card_title: active.card_title.clone(),
        state: active.state.clone(),
        planned_seconds: active.planned_seconds,
        effective_seconds: active.effective_live(now),
        started_at: active.started_at.clone(),
        instance_date: active.instance_date.clone(),
    });
    let business_date = business_date_string(now);
    let mut today = conn.query_row(
        "SELECT
            COALESCE(SUM(ti.planned_seconds), 0),
            COALESCE(SUM(ti.effective_seconds), 0),
            COUNT(*),
            COALESCE(SUM(CASE WHEN ti.state = 'done' THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN ti.state = 'missed' THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN ti.state IN ('running','paused') THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN ti.state = 'pending' THEN 1 ELSE 0 END), 0)
         FROM task_instances ti
         JOIN kanban_cards c ON c.id = ti.card_id
         WHERE ti.instance_date = ?1 AND c.deleted_at IS NULL",
        params![business_date],
        |row| {
            Ok(TimerToday {
                business_date: business_date.clone(),
                planned_seconds: row.get(0)?,
                effective_seconds: row.get(1)?,
                total_count: row.get(2)?,
                completed_count: row.get(3)?,
                missed_count: row.get(4)?,
                partial_count: row.get(5)?,
                pending_count: row.get(6)?,
            })
        },
    )?;
    if let Some(active) = active.as_ref() {
        if active.state == "running" && active.instance_date == business_date {
            if let Some(since) = active.active_since {
                today.effective_seconds += seconds_between(since, now);
            }
        }
    }
    Ok(TimerState {
        active: active_dto,
        today,
        server_now: fmt_utc(now),
    })
}

pub fn timer_state(conn: &Connection) -> Result<TimerState> {
    build_timer_state(conn, Utc::now())
}

/// 启动时恢复：把上次崩溃遗留的 running 会话改成 paused，关闭多余的 open 会话，
/// 并重新汇总所有实例与卡片的有效时长。返回恢复出来的 active（如果有）。
pub fn recover_open_sessions(conn: &mut Connection, now: DateTime<Utc>) -> Result<()> {
    let tx = conn.transaction()?;
    {
        let mut stmt = tx.prepare(
            "SELECT id, pause_log FROM sessions WHERE state = 'running' AND ended_at IS NULL ORDER BY id DESC",
        )?;
        let rows: Vec<(i64, String)> = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        drop(stmt);
        for (session_id, pause_log) in rows {
            let log = append_log(
                &pause_log,
                json!({"type": "recovered", "reason": "unclean_shutdown", "at": fmt_utc(now)}),
            );
            tx.execute(
                "UPDATE sessions SET state = 'paused', active_since = NULL,
                        heartbeat_at = COALESCE(heartbeat_at, started_at), pause_log = ?1 WHERE id = ?2",
                params![log, session_id],
            )?;
        }
    }
    // 只保留一个 open session（最新），其它关闭
    let mut open_sessions: Vec<(i64, String)> = {
        let mut stmt = tx.prepare(
            "SELECT id, pause_log FROM sessions WHERE ended_at IS NULL AND state = 'paused' ORDER BY id DESC",
        )?;
        let rows = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        rows
    };
    if open_sessions.len() > 1 {
        open_sessions.remove(0);
        for (session_id, pause_log) in open_sessions {
            let log = append_log(
                &pause_log,
                json!({"type": "closed", "reason": "recovered_stale", "at": fmt_utc(now)}),
            );
            tx.execute(
                "UPDATE sessions SET ended_at = ?1, pause_log = ?2 WHERE id = ?3",
                params![fmt_utc(now), log, session_id],
            )?;
        }
    }
    tx.execute(
        "UPDATE task_instances SET state = 'paused'
         WHERE id IN (SELECT instance_id FROM sessions WHERE ended_at IS NULL AND state = 'paused')",
        [],
    )?;
    tx.execute(
        "UPDATE task_instances
         SET effective_seconds = COALESCE((SELECT SUM(effective_seconds) FROM sessions WHERE instance_id = task_instances.id), 0)",
        [],
    )?;
    tx.execute(
        "UPDATE kanban_cards
         SET effective_seconds = COALESCE((SELECT SUM(effective_seconds) FROM task_instances WHERE card_id = kanban_cards.id), 0)",
        [],
    )?;
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrate;
    use rusqlite::Connection;

    fn memory_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrate(&conn).unwrap();
        conn
    }

    fn seed_card(conn: &Connection, id: i64, status: &str, planned: i64) {
        conn.execute(
            "INSERT INTO kanban_cards(id, code, title, status, planned_seconds, effective_seconds, sort_order, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 0, 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')",
            params![id, format!("ROOT-{id}"), format!("任务{id}"), status, planned],
        )
        .unwrap();
    }

    fn add_pending_instance(conn: &Connection, id: i64, card_id: i64, start: DateTime<Utc>, planned: i64) -> i64 {
        conn.execute(
            "INSERT INTO task_instances(id, card_id, instance_date, start_at, end_at, state, planned_seconds, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6, ?4)",
            params![
                id,
                card_id,
                business_date_string(start),
                fmt_utc(start),
                fmt_utc(start + chrono::Duration::seconds(planned)),
                planned
            ],
        )
        .unwrap();
        id
    }

    #[test]
    fn pause_resume_accumulates_effective_time() {
        let mut conn = memory_db();
        seed_card(&conn, 1, "todo", 600);
        let now = Utc::now();
        // 用过去的时刻模拟已经进行的会话，避免测试依赖真实等待
        let start = now - chrono::Duration::seconds(90);
        let tx = conn.transaction().unwrap();
        seed_card(&tx, 2, "todo", 600);
        let _ = start;
        tx.commit().unwrap();
        // 用真实的 start 流程再手动把 active_since 调早，模拟流逝时间
        let outcome = start_card(&mut conn, 1, false).unwrap();
        assert!(outcome.started);
        let active = get_active(&conn).unwrap().unwrap();
        conn.execute(
            "UPDATE sessions SET active_since = ?1 WHERE id = ?2",
            params![fmt_utc(active.active_since.unwrap() - chrono::Duration::seconds(90)), active.session_id],
        )
        .unwrap();
        assert!(pause_active(&mut conn).unwrap());
        let state = timer_state(&conn).unwrap();
        let active_id = active.session_id;
        let effective: i64 = conn
            .query_row("SELECT effective_seconds FROM sessions WHERE id = ?1", params![active_id], |row| row.get(0))
            .unwrap();
        assert!(effective >= 90, "effective={effective}");
        assert_eq!(state.active.unwrap().state, "paused");
        assert!(resume_active(&mut conn).unwrap());
        assert_eq!(timer_state(&conn).unwrap().active.unwrap().state, "running");
        let complete = complete_active(&mut conn).unwrap();
        assert!(complete.effective_seconds >= 90);
        let state = timer_state(&conn).unwrap();
        assert!(state.active.is_none());
        assert_eq!(state.today.completed_count, 1);
    }

    #[test]
    fn only_one_task_can_run_and_switch_needs_permission() {
        let mut conn = memory_db();
        seed_card(&conn, 1, "todo", 600);
        seed_card(&conn, 2, "todo", 600);
        let now = Utc::now();
        let tx = conn.transaction().unwrap();
        add_pending_instance(&tx, 10, 1, now - chrono::Duration::seconds(60), 600);
        add_pending_instance(&tx, 11, 2, now - chrono::Duration::seconds(60), 600);
        tx.commit().unwrap();
        start_instance(&mut conn, 10, false).unwrap();
        let conflict = start_instance(&mut conn, 11, false).unwrap();
        assert!(conflict.started == false);
        assert!(conflict.conflict.is_some());
        let switched = start_instance(&mut conn, 11, true).unwrap();
        assert!(switched.started);
        let state = timer_state(&conn).unwrap();
        assert_eq!(state.active.unwrap().instance_id, 11);
        let doing: i64 = conn
            .query_row("SELECT COUNT(*) FROM kanban_cards WHERE status = 'doing'", [], |row| row.get(0))
            .unwrap();
        assert_eq!(doing, 1);
        let old_card_status: String = conn
            .query_row("SELECT status FROM kanban_cards WHERE id = 1", [], |row| row.get(0))
            .unwrap();
        assert_eq!(old_card_status, "todo");
    }

    #[test]
    fn heartbeat_persists_running_seconds_without_changing_state() {
        let mut conn = memory_db();
        seed_card(&conn, 1, "todo", 600);
        let started = start_card(&mut conn, 1, false).unwrap();
        assert!(started.started);
        let active = get_active(&conn).unwrap().unwrap();
        let now = active.active_since.unwrap() + chrono::Duration::seconds(35);
        conn.execute(
            "UPDATE sessions SET active_since = ?1 WHERE id = ?2",
            params![fmt_utc(now - chrono::Duration::seconds(35)), active.session_id],
        )
        .unwrap();
        let added = heartbeat(&mut conn, now).unwrap();
        assert_eq!(added, 35);
        let still_running = get_active(&conn).unwrap().unwrap();
        assert_eq!(still_running.state, "running");
        assert_eq!(still_running.effective_seconds, 35);
        let session_effective: i64 = conn
            .query_row(
                "SELECT effective_seconds FROM sessions WHERE id = ?1",
                params![active.session_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(session_effective, 35);
        let instance_effective: i64 = conn
            .query_row(
                "SELECT effective_seconds FROM task_instances WHERE id = ?1",
                params![active.instance_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(instance_effective, 35);
    }

    #[test]
    fn manual_entry_logs_a_manual_session_without_creating_an_active_timer() {
        let mut conn = memory_db();
        seed_card(&conn, 1, "todo", 600);
        add_manual(&mut conn, 1, 25, "线下完成").unwrap();
        let instances: i64 = conn
            .query_row("SELECT COUNT(*) FROM task_instances WHERE card_id = 1", [], |row| row.get(0))
            .unwrap();
        assert_eq!(instances, 1);
        let (effective, flags): (i64, i64) = conn
            .query_row(
                "SELECT effective_seconds, remind_flags FROM task_instances WHERE card_id = 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(effective, 1500);
        assert_eq!(flags, 31);
        let (manual, session_seconds, session_state): (i64, i64, String) = conn
            .query_row(
                "SELECT manual, effective_seconds, state FROM sessions WHERE instance_id = (SELECT id FROM task_instances WHERE card_id = 1)",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(manual, 1);
        assert_eq!(session_seconds, 1500);
        assert_eq!(session_state, "done");
        assert!(get_active(&conn).unwrap().is_none());
    }

    #[test]
    fn idle_pause_deducts_time_beyond_threshold() {
        let mut conn = memory_db();
        seed_card(&conn, 1, "todo", 600);
        let now = Utc::now();
        start_card(&mut conn, 1, false).unwrap();
        let active = get_active(&conn).unwrap().unwrap();
        // 把开始时间调早 10 分钟，模拟已经计时 10 分钟
        conn.execute(
            "UPDATE sessions SET active_since = ?1 WHERE id = ?2",
            params![fmt_utc(now - chrono::Duration::seconds(600)), active.session_id],
        )
        .unwrap();
        let outcome = auto_pause_idle(&mut conn, Utc::now(), 300, 180).unwrap();
        let outcome = outcome.expect("should auto pause");
        // 600 秒中扣除超过阈值 3 分钟的 120 秒，最多保留 480 秒
        assert!(outcome.effective_seconds >= 470 && outcome.effective_seconds <= 485, "{}", outcome.effective_seconds);
        assert_eq!(timer_state(&conn).unwrap().active.unwrap().state, "paused");
    }

    #[test]
    fn recovery_turns_running_into_paused_and_keeps_effective() {
        let mut conn = memory_db();
        seed_card(&conn, 1, "todo", 600);
        start_card(&mut conn, 1, false).unwrap();
        let active = get_active(&conn).unwrap().unwrap();
        conn.execute(
            "UPDATE sessions SET effective_seconds = 120, active_since = ?1, heartbeat_at = ?1 WHERE id = ?2",
            params![fmt_utc(Utc::now() - chrono::Duration::seconds(300)), active.session_id],
        )
        .unwrap();
        recover_open_sessions(&mut conn, Utc::now()).unwrap();
        let state = timer_state(&conn).unwrap();
        let active = state.active.expect("recovered paused timer");
        assert_eq!(active.state, "paused");
        assert!(active.effective_seconds >= 120);
        let instance_effective: i64 = conn
            .query_row("SELECT effective_seconds FROM task_instances WHERE id = ?1", params![active.instance_id], |row| row.get(0))
            .unwrap();
        assert_eq!(instance_effective, active.effective_seconds);
    }
}
