use crate::models::{PetBubble, ReminderPayload, ReportPayload, Settings};
use crate::reporting::run_report_job;
use crate::state::AppState;
use crate::timer_ops::{FLAG_END, FLAG_LATE, FLAG_PRE, FLAG_START, FLAG_STRONG};
use crate::util::*;
use anyhow::Result;
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use rusqlite::{params, Connection};
use serde_json::json;
use std::sync::Arc;
use std::time::Duration;

#[derive(Debug, Default)]
struct SchedulerActions {
    bubbles: Vec<PetBubble>,
    strong: Vec<ReminderPayload>,
    remind_event: bool,
    report_dates: Vec<String>,
}

#[derive(Debug, Clone)]
struct Candidate {
    id: i64,
    card_id: i64,
    code: String,
    title: String,
    instance_date: String,
    start_at: String,
    state: String,
    planned_seconds: i64,
    effective_seconds: i64,
    remind_flags: i64,
    start: DateTime<Utc>,
    end: DateTime<Utc>,
}

pub fn spawn_scheduler(state: Arc<AppState>) {
    tauri::async_runtime::spawn(async move {
        let mut last_tick: Option<DateTime<Utc>> = None;
        loop {
            let now = Utc::now();
            let startup = last_tick.is_none();
            let elapsed = last_tick
                .map(|last| (now - last).num_seconds())
                .unwrap_or(0);
            let catch_up = startup || elapsed > 5;
            last_tick = Some(now);
            let settings = state.settings.read().unwrap().clone();
            let result = {
                let mut conn = state.db.lock().unwrap();
                scheduler_tick(&mut conn, &settings, now, catch_up, startup)
            };
            match result {
                Ok(actions) => dispatch(&state, actions),
                Err(error) => {
                    eprintln!("[scheduler] tick failed: {error:#}");
                }
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    });
}

fn scheduler_tick(
    conn: &mut Connection,
    settings: &Settings,
    now: DateTime<Utc>,
    catch_up: bool,
    startup: bool,
) -> Result<SchedulerActions> {
    let mut actions = SchedulerActions::default();
    mark_missed(conn, now)?;
    scan_reminders(conn, settings, now, catch_up, &mut actions)?;

    let reports = run_report_job(conn, now, &settings.report_time, startup)?;
    let today = business_date_string(now);
    let mut backfilled = 0usize;
    for payload in reports {
        actions.report_dates.push(payload.date.clone());
        if payload.date == today {
            actions.bubbles.push(report_bubble(payload));
        } else {
            backfilled += 1;
        }
    }
    if backfilled > 0 {
        let mut bubble = PetBubble::info(
            format!("已补生成 {backfilled} 份自律日报"),
            "点击查看最近的日报",
        );
        bubble.kind = "report".into();
        bubble.action = Some("open-report".into());
        bubble.action_label = Some("查看报告".into());
        actions.bubbles.push(bubble);
    }
    Ok(actions)
}

fn report_bubble(payload: ReportPayload) -> PetBubble {
    let totals = payload.totals;
    let body = format!(
        "计划 {} · 有效 {} · 自律率 {:.0}%",
        format_duration_zh(totals.planned_seconds),
        format_duration_zh(totals.effective_seconds),
        totals.autonomy_rate
    );
    let mut bubble = PetBubble::info("今日自律报告已生成", body);
    bubble.kind = "report".into();
    bubble.action = Some("open-report".into());
    bubble.action_label = Some("查看报告".into());
    bubble
}

fn dispatch(state: &AppState, actions: SchedulerActions) {
    if actions.remind_event {
        state.emit_event("pet:remind", json!({}));
    }
    for bubble in actions.bubbles {
        state.emit_bubble(bubble);
    }
    for payload in actions.strong {
        state.show_strong_reminder(payload);
    }
    for date in actions.report_dates {
        state.emit_event("report:generated", json!({"date": date}));
    }
}

/// 到点仍未开始的未完成实例标记为 missed，并写一条触发记录。
fn mark_missed(conn: &mut Connection, now: DateTime<Utc>) -> Result<()> {
    let now_iso = fmt_utc(now);
    let floor = date_string(business_date_at(now) - ChronoDuration::days(31));
    let tx = conn.transaction()?;
    let rows: Vec<(i64, String, String)> = {
        let mut stmt = tx.prepare(
            "SELECT ti.id, ti.end_at, ti.instance_date
             FROM task_instances ti
             JOIN kanban_cards c ON c.id = ti.card_id
             WHERE c.deleted_at IS NULL AND ti.state = 'pending' AND ti.end_at < ?1
               AND ti.instance_date >= ?2
             ORDER BY ti.end_at ASC LIMIT 500",
        )?;
        let values = stmt
            .query_map(params![now_iso, floor], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        values
    };
    for (instance_id, end_at, instance_date) in rows {
        tx.execute(
            "UPDATE task_instances SET state = 'missed', remind_flags = remind_flags | ?1 WHERE id = ?2",
            params![FLAG_END | FLAG_PRE | FLAG_START | FLAG_STRONG, instance_id],
        )?;
        tx.execute(
            "INSERT INTO reminder_triggers(instance_id, kind, planned_at, fired_at, late, payload_json)
             VALUES (?1, 'missed', ?2, ?3, 0, ?4)",
            params![
                instance_id,
                end_at,
                now_iso,
                json!({"instanceDate": instance_date}).to_string()
            ],
        )?;
    }
    tx.commit()?;
    Ok(())
}

fn load_candidates(conn: &Connection, settings: &Settings, now: DateTime<Utc>) -> Result<Vec<Candidate>> {
    let pre = fmt_utc(now + ChronoDuration::minutes(settings.pre_remind_minutes.max(0) + 1));
    let now_iso = fmt_utc(now);
    let end_window = fmt_utc(now + ChronoDuration::minutes(settings.end_remind_minutes.max(0) + 1));
    let mut stmt = conn.prepare(
        "SELECT ti.id, ti.card_id, c.code, c.title, ti.instance_date, ti.start_at, ti.end_at,
                ti.state, ti.planned_seconds, ti.effective_seconds, ti.remind_flags
         FROM task_instances ti
         JOIN kanban_cards c ON c.id = ti.card_id
         WHERE c.deleted_at IS NULL AND ti.remind_flags != 31 AND (
             (ti.state = 'pending' AND ti.start_at <= ?1 AND ti.end_at > ?2)
             OR (ti.state IN ('running','paused') AND ti.end_at <= ?3 AND ti.end_at > ?2)
         )
         ORDER BY ti.start_at ASC, ti.id ASC LIMIT 500",
    )?;
    let rows = stmt
        .query_map(params![pre, now_iso, end_window], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, String>(6)?,
                row.get::<_, String>(7)?,
                row.get::<_, i64>(8)?,
                row.get::<_, i64>(9)?,
                row.get::<_, i64>(10)?,
            ))
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    let mut candidates = Vec::new();
    for row in rows {
        let Some(start) = parse_utc(&row.5) else { continue };
        let Some(end) = parse_utc(&row.6) else { continue };
        candidates.push(Candidate {
            id: row.0,
            card_id: row.1,
            code: row.2,
            title: row.3,
            instance_date: row.4,
            start_at: row.5,
            state: row.7,
            planned_seconds: row.8,
            effective_seconds: row.9,
            remind_flags: row.10,
            start,
            end,
        });
    }
    Ok(candidates)
}

#[derive(Debug, Clone, Copy)]
enum ReminderKind {
    Pre,
    Start,
    Strong,
    End,
}

impl ReminderKind {
    fn flag(self) -> i64 {
        match self {
            ReminderKind::Pre => FLAG_PRE,
            ReminderKind::Start => FLAG_START,
            ReminderKind::Strong => FLAG_STRONG,
            ReminderKind::End => FLAG_END,
        }
    }
    fn label(self) -> &'static str {
        match self {
            ReminderKind::Pre => "pre",
            ReminderKind::Start => "start",
            ReminderKind::Strong => "strong",
            ReminderKind::End => "end",
        }
    }
    fn planned_at(self, candidate: &Candidate, settings: &Settings) -> DateTime<Utc> {
        match self {
            ReminderKind::Pre => candidate.start - ChronoDuration::minutes(settings.pre_remind_minutes),
            ReminderKind::Start => candidate.start,
            ReminderKind::Strong => candidate.start + ChronoDuration::minutes(settings.strong_delay_minutes),
            ReminderKind::End => candidate.end - ChronoDuration::minutes(settings.end_remind_minutes),
        }
    }
}

fn scan_reminders(
    conn: &mut Connection,
    settings: &Settings,
    now: DateTime<Utc>,
    catch_up: bool,
    actions: &mut SchedulerActions,
) -> Result<()> {
    let candidates = load_candidates(conn, settings, now)?;
    if candidates.is_empty() {
        return Ok(());
    }
    let tx = conn.transaction()?;
    for candidate in candidates {
        let pre_window = candidate.start - ChronoDuration::minutes(settings.pre_remind_minutes);
        let strong_at = candidate.start + ChronoDuration::minutes(settings.strong_delay_minutes);
        let end_window = candidate.end - ChronoDuration::minutes(settings.end_remind_minutes);
        let mut due: Vec<ReminderKind> = Vec::new();
        let mut consume: i64 = 0;

        if candidate.state == "pending" {
            if now < candidate.start {
                if candidate.remind_flags & FLAG_PRE == 0 && now >= pre_window {
                    due.push(ReminderKind::Pre);
                }
            } else if now < candidate.end {
                if candidate.remind_flags & FLAG_START == 0 {
                    due.push(ReminderKind::Start);
                }
                if candidate.remind_flags & FLAG_STRONG == 0 && now >= strong_at {
                    due.push(ReminderKind::Strong);
                }
                if candidate.remind_flags & FLAG_PRE == 0 {
                    consume |= FLAG_PRE;
                }
            }
        } else if candidate.state == "running" || candidate.state == "paused" {
            if candidate.remind_flags & FLAG_END == 0 && now >= end_window && now < candidate.end {
                due.push(ReminderKind::End);
            }
        }

        if due.is_empty() {
            if consume != 0 {
                tx.execute(
                    "UPDATE task_instances SET remind_flags = remind_flags | ?1 WHERE id = ?2",
                    params![consume, candidate.id],
                )?;
            }
            continue;
        }

        // 若一次扫描跨过了多个提醒点（休眠/启动补偿），只补发最近的一个，
        // 避免同一任务一瞬间弹出 3 条气泡。之前的提醒点全部标记为已消费。
        let fire_kind = if due.len() > 1 || catch_up {
            *due.last().unwrap()
        } else {
            due[0]
        };
        let mut flags_to_add = consume;
        for kind in &due {
            flags_to_add |= kind.flag();
        }
        let planned_at = fire_kind.planned_at(&candidate, settings);
        let late = catch_up || now > planned_at + ChronoDuration::seconds(60);
        if late {
            flags_to_add |= FLAG_LATE;
        }

        let bubble = build_reminder_bubble(fire_kind, &candidate, settings);
        let mut is_strong = false;
        if matches!(fire_kind, ReminderKind::Strong) {
            is_strong = true;
            actions.strong.push(ReminderPayload {
                id: uuid::Uuid::new_v4().to_string(),
                instance_id: candidate.id,
                card_id: candidate.card_id,
                title: candidate.title.clone(),
                code: candidate.code.clone(),
                start_at: candidate.start_at.clone(),
                planned_seconds: candidate.planned_seconds,
                scheduled_time: local_hm(candidate.start),
                delay_minutes: settings.strong_delay_minutes,
            });
        }
        tx.execute(
            "UPDATE task_instances SET remind_flags = remind_flags | ?1 WHERE id = ?2",
            params![flags_to_add, candidate.id],
        )?;
        tx.execute(
            "INSERT INTO reminder_triggers(instance_id, kind, planned_at, fired_at, late, payload_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                candidate.id,
                fire_kind.label(),
                fmt_utc(planned_at),
                fmt_utc(now),
                if late { 1 } else { 0 },
                json!({
                    "bubble": bubble.id,
                    "instanceDate": candidate.instance_date,
                    "strong": is_strong
                })
                .to_string()
            ],
        )?;
        actions.bubbles.push(bubble);
        actions.remind_event = true;
    }
    tx.commit()?;
    Ok(())
}

fn build_reminder_bubble(kind: ReminderKind, candidate: &Candidate, settings: &Settings) -> PetBubble {
    let clock = local_hm(candidate.start);
    let planned = format_duration_zh(candidate.planned_seconds);
    let (bubble_kind, title, body, action, action_label) = match kind {
        ReminderKind::Pre => (
            "remind",
            format!("还有 {} 分钟开始", settings.pre_remind_minutes),
            format!("「{}」计划 {planned}", candidate.title),
            Some("start"),
            Some("开始"),
        ),
        ReminderKind::Start => (
            "remind",
            "该开始啦".to_string(),
            format!("「{}」计划 {planned} · 点击开始专注", candidate.title),
            Some("start"),
            Some("开始"),
        ),
        ReminderKind::Strong => (
            "overdue",
            "还没开始".to_string(),
            format!(
                "「{}」已到点 {} 分钟，现在开始还来得及",
                candidate.title, settings.strong_delay_minutes
            ),
            Some("start"),
            Some("开始"),
        ),
        ReminderKind::End => (
            "remind",
            format!("还有 {} 分钟结束", settings.end_remind_minutes),
            format!(
                "「{}」有效专注 {} / 计划 {planned}",
                candidate.title,
                format_clock_zh(candidate.effective_seconds)
            ),
            Some("open-task"),
            Some("查看"),
        ),
    };
    PetBubble {
        id: uuid::Uuid::new_v4().to_string(),
        kind: bubble_kind.into(),
        time: Some(clock),
        title,
        body,
        action: action.map(str::to_string),
        action_label: action_label.map(str::to_string),
        card_id: Some(candidate.card_id),
        instance_id: Some(candidate.id),
        created_at: now_iso(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrate;
    use crate::timer_ops::{FLAG_STRONG, FOCUS_FLAGS};
    use chrono::TimeZone;
    use rusqlite::params;

    fn memory_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrate(&conn).unwrap();
        conn
    }

    fn card_and_instance(conn: &Connection, state: &str, start: DateTime<Utc>, end: DateTime<Utc>, flags: i64) -> i64 {
        conn.execute(
            "INSERT INTO kanban_cards(id, code, title, status, planned_seconds, effective_seconds, sort_order, created_at, updated_at)
             VALUES (1, 'ROOT-1', '背单词', 'todo', 2400, 0, 1, ?1, ?1)",
            params![fmt_utc(start)],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO task_instances(id, card_id, instance_date, start_at, end_at, state, planned_seconds, effective_seconds, remind_flags, created_at)
             VALUES (1, 1, ?1, ?2, ?3, ?4, 2400, 0, ?5, ?2)",
            params![business_date_string(start), fmt_utc(start), fmt_utc(end), state, flags],
        )
        .unwrap();
        1
    }

    fn at(hour: u32, minute: u32, second: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 24, hour, minute, second).unwrap()
    }

    #[test]
    fn reminders_fire_once_each_and_strong_follows_start() {
        let mut conn = memory_db();
        let start = at(8, 0, 0);
        let end = at(8, 40, 0);
        card_and_instance(&conn, "pending", start, end, 0);
        let settings = Settings::default();

        let mut actions = SchedulerActions::default();
        scan_reminders(&mut conn, &settings, at(7, 55, 0), false, &mut actions).unwrap();
        assert_eq!(actions.bubbles.len(), 1);
        assert_eq!(actions.bubbles[0].title, "还有 5 分钟开始");
        assert!(actions.strong.is_empty());
        let flags: i64 = conn.query_row("SELECT remind_flags FROM task_instances WHERE id = 1", [], |row| row.get(0)).unwrap();
        assert_eq!(flags & FLAG_PRE, FLAG_PRE);

        let mut actions = SchedulerActions::default();
        scan_reminders(&mut conn, &settings, at(7, 56, 0), false, &mut actions).unwrap();
        assert!(actions.bubbles.is_empty(), "pre reminder should be idempotent");

        let mut actions = SchedulerActions::default();
        scan_reminders(&mut conn, &settings, at(8, 0, 1), false, &mut actions).unwrap();
        assert_eq!(actions.bubbles.len(), 1);
        assert_eq!(actions.bubbles[0].title, "该开始啦");

        let mut actions = SchedulerActions::default();
        scan_reminders(&mut conn, &settings, at(8, 5, 2), false, &mut actions).unwrap();
        assert_eq!(actions.bubbles.len(), 1);
        assert_eq!(actions.bubbles[0].kind, "overdue");
        assert_eq!(actions.strong.len(), 1);
        assert_eq!(actions.strong[0].title, "背单词");

        let mut actions = SchedulerActions::default();
        scan_reminders(&mut conn, &settings, at(8, 6, 0), false, &mut actions).unwrap();
        assert!(actions.bubbles.is_empty(), "strong reminder should be idempotent");
    }

    #[test]
    fn catch_up_fires_only_the_latest_due_reminder_and_marks_late() {
        let mut conn = memory_db();
        let start = at(8, 0, 0);
        let end = at(8, 40, 0);
        card_and_instance(&conn, "pending", start, end, 0);
        let settings = Settings::default();
        let mut actions = SchedulerActions::default();
        scan_reminders(&mut conn, &settings, at(8, 6, 30), true, &mut actions).unwrap();
        assert_eq!(actions.bubbles.len(), 1);
        assert_eq!(actions.bubbles[0].kind, "overdue");
        assert!(actions.bubbles[0].title.contains("还没开始") || actions.bubbles[0].title == "还没开始");
        let (flags, late_rows): (i64, i64) = conn
            .query_row(
                "SELECT ti.remind_flags, (SELECT COUNT(*) FROM reminder_triggers t WHERE t.instance_id = ti.id AND t.late = 1)
                 FROM task_instances ti WHERE ti.id = 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(flags & (FLAG_START | FLAG_STRONG), FLAG_START | FLAG_STRONG);
        assert_eq!(flags & FLAG_LATE, FLAG_LATE);
        assert_eq!(late_rows, 1);
    }

    #[test]
    fn missed_tasks_are_marked_and_end_reminder_fires_for_running_task() {
        let mut conn = memory_db();
        let start = at(8, 0, 0);
        let end = at(8, 40, 0);
        card_and_instance(&conn, "pending", start, end, 0);
        mark_missed(&mut conn, at(8, 40, 1)).unwrap();
        let state: String = conn.query_row("SELECT state FROM task_instances WHERE id = 1", [], |row| row.get(0)).unwrap();
        assert_eq!(state, "missed");
        // Calling again must keep it missed and not duplicate the trigger record.
        mark_missed(&mut conn, at(8, 41, 0)).unwrap();
        let triggers: i64 = conn.query_row("SELECT COUNT(*) FROM reminder_triggers WHERE kind = 'missed'", [], |row| row.get(0)).unwrap();
        assert_eq!(triggers, 1);

        let mut conn = memory_db();
        card_and_instance(&conn, "running", start, end, FOCUS_FLAGS);
        let mut actions = SchedulerActions::default();
        scan_reminders(&mut conn, &Settings::default(), at(8, 38, 30), false, &mut actions).unwrap();
        assert_eq!(actions.bubbles.len(), 1);
        assert_eq!(actions.bubbles[0].title, "还有 2 分钟结束");
        assert_eq!(actions.bubbles[0].action.as_deref(), Some("open-task"));
        let flags: i64 = conn.query_row("SELECT remind_flags FROM task_instances WHERE id = 1", [], |row| row.get(0)).unwrap();
        assert_eq!(flags & FLAG_END, FLAG_END);
    }

    #[test]
    fn report_job_generates_missing_report_when_due() {
        let mut conn = memory_db();
        conn.execute(
            "INSERT INTO kanban_cards(id, code, title, status, planned_seconds, effective_seconds, sort_order, created_at, updated_at)
             VALUES (1, 'ROOT-1', '背单词', 'done', 2400, 2400, 1, '2026-12-23T00:00:00.000Z', '2026-12-23T00:00:00.000Z')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO task_instances(id, card_id, instance_date, start_at, end_at, state, planned_seconds, effective_seconds, created_at)
             VALUES (1, 1, '2026-12-23', '2026-12-23T08:00:00.000Z', '2026-12-23T08:40:00.000Z', 'done', 2400, 2400, '2026-12-23T08:00:00.000Z')",
            [],
        )
        .unwrap();
        // 2026-12-23 23:59:50 local is in the due phase.
        let due = crate::util::local_datetime_to_utc("2026-12-23", "23:59").unwrap()
            + chrono::Duration::seconds(55);
        let generated = run_report_job(&mut conn, due, "23:59:50", true).unwrap();
        assert_eq!(generated.len(), 1);
        assert_eq!(generated[0].date, "2026-12-23");
        assert_eq!(generated[0].totals.completed_count, 1);
        // Running the job again at the same time does not create or return another snapshot.
        let generated_again = run_report_job(&mut conn, due, "23:59:50", false).unwrap();
        assert!(generated_again.is_empty());
    }

    #[test]
    fn report_backfill_generates_missing_previous_days() {
        let mut conn = memory_db();
        conn.execute(
            "INSERT INTO reports(date, payload_json, generated_at) VALUES ('2026-12-20', '{}', '2026-12-20T15:59:50.000Z')",
            [],
        )
        .unwrap();
        let now = crate::util::local_datetime_to_utc("2026-12-23", "10:00").unwrap();
        let missing = crate::reporting::missing_dates_to_backfill(&conn, now).unwrap();
        assert_eq!(missing, vec!["2026-12-21", "2026-12-22"]);
    }
}
