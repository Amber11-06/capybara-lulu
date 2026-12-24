use crate::board_ops::next_card_code_tx;
use crate::models::{ReportPayload, ReportTask, SeedDemoResult};
use crate::reporting::{compute_totals, dates_for_demo, insert_report};
use crate::timer_ops::create_instance_tx;
use crate::util::*;
use anyhow::{anyhow, bail, Result};
use chrono::{DateTime, Duration, Local, NaiveTime, TimeZone, Utc};
use rusqlite::{params, Connection, Transaction};

fn insert_demo_card(
    tx: &Transaction<'_>,
    title: &str,
    status: &str,
    planned_seconds: i64,
    effective_seconds: i64,
    priority: &str,
    notes: &str,
    subtask_done: i64,
    subtask_total: i64,
    sort_order: f64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    completed_at: Option<DateTime<Utc>>,
) -> Result<i64> {
    let code = next_card_code_tx(tx)?;
    tx.execute(
        "INSERT INTO kanban_cards(code, title, status, assignee, subtask_done, subtask_total, sort_order,
                planned_seconds, effective_seconds, priority, notes, created_at, updated_at, completed_at)
         VALUES (?1, ?2, ?3, '我', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        params![
            code,
            title,
            status,
            subtask_done,
            subtask_total,
            sort_order,
            planned_seconds,
            effective_seconds,
            priority,
            notes,
            fmt_utc(created_at),
            fmt_utc(updated_at),
            completed_at.map(fmt_utc)
        ],
    )?;
    Ok(tx.last_insert_rowid())
}

fn insert_done_instance(
    tx: &Transaction<'_>,
    card_id: i64,
    instance_date: &str,
    start: DateTime<Utc>,
    planned_seconds: i64,
    effective_seconds: i64,
) -> Result<()> {
    tx.execute(
        "INSERT INTO task_instances(card_id, instance_date, start_at, end_at, state, planned_seconds, effective_seconds, remind_flags, created_at)
         VALUES (?1, ?2, ?3, ?4, 'done', ?5, ?6, 31, ?3)",
        params![
            card_id,
            instance_date,
            fmt_utc(start),
            fmt_utc(start + Duration::seconds(planned_seconds)),
            planned_seconds,
            effective_seconds
        ],
    )?;
    let instance_id = tx.last_insert_rowid();
    tx.execute(
        "UPDATE kanban_cards SET instance_id = ?1 WHERE id = ?2",
        params![instance_id, card_id],
    )?;
    tx.execute(
        "INSERT INTO sessions(instance_id, started_at, ended_at, heartbeat_at, effective_seconds, pause_log, state, manual, note, created_at)
         VALUES (?1, ?2, ?3, ?3, ?4, '[]', 'done', 0, '示例数据', ?2)",
        params![
            instance_id,
            fmt_utc(start),
            fmt_utc(start + Duration::seconds(effective_seconds)),
            effective_seconds
        ],
    )?;
    Ok(())
}

fn demo_tasks(index: usize) -> Vec<ReportTask> {
    let progress = 0.56 + index as f64 * 0.012 + (index as f64 * 0.7).sin() * 0.035;
    let progress = progress.clamp(0.45, 0.96);
    let plans = [
        ("LULU-01", "背单词 40 个", 30_i64, "done"),
        ("LULU-02", "高数 · 极限与连续", 60_i64, "done"),
        ("LULU-03", "阅读 30 页", 25_i64, "paused"),
        ("LULU-04", "整理 Python 笔记", 20_i64, "done"),
        ("LULU-05", "晨间运动", 15_i64, "missed"),
    ];
    let mut tasks = Vec::new();
    for (task_index, (code, title, planned_minutes, state)) in plans.iter().enumerate() {
        if *state == "missed" && index % 4 != 1 {
            continue;
        }
        let planned_seconds = planned_minutes * 60;
        let factor = match *state {
            "done" => progress + task_index as f64 * 0.02,
            "paused" => progress * 0.62,
            _ => 0.0,
        };
        let effective_seconds = if *state == "missed" {
            0
        } else {
            ((planned_seconds as f64 * factor).round() as i64).min(planned_seconds)
        };
        tasks.push(ReportTask {
            instance_id: -(index as i64 * 10 + task_index as i64 + 1),
            card_id: None,
            code: code.to_string(),
            title: title.to_string(),
            state: state.to_string(),
            planned_seconds,
            effective_seconds,
            start_at: None,
            end_at: None,
        });
    }
    tasks
}

fn seed_reports(conn: &Connection, now: DateTime<Utc>, count: i64) -> Result<i64> {
    let mut inserted = 0;
    for (index, date) in dates_for_demo(count, now).into_iter().enumerate() {
        let tasks = demo_tasks(index);
        let totals = compute_totals(&tasks);
        let generated_at = local_date_time_utc(&date, NaiveTime::from_hms_opt(23, 59, 50).unwrap())
            .map(fmt_utc)
            .unwrap_or_else(|_| now_iso());
        let payload = ReportPayload {
            date,
            generated_at,
            totals,
            tasks,
        };
        if insert_report(conn, &payload)? {
            inserted += 1;
        }
    }
    Ok(inserted)
}

fn local_date_time_utc(date: &str, time: NaiveTime) -> Result<DateTime<Utc>> {
    let naive = parse_local_date(date)?.and_time(time);
    match Local.from_local_datetime(&naive) {
        chrono::LocalResult::Single(value) => Ok(value.with_timezone(&Utc)),
        chrono::LocalResult::Ambiguous(first, _) => Ok(first.with_timezone(&Utc)),
        chrono::LocalResult::None => bail!("本地时间不存在"),
    }
}

fn assert_empty_workspace(conn: &Connection) -> Result<()> {
    let cards: i64 = conn.query_row(
        "SELECT COUNT(*) FROM kanban_cards WHERE deleted_at IS NULL",
        [],
        |row| row.get(0),
    )?;
    let documents: i64 = conn.query_row("SELECT COUNT(*) FROM documents", [], |row| row.get(0))?;
    if cards > 0 || documents > 0 {
        bail!("工作台不是空的。请先在「设置 → 重置工作区」中清空数据，再载入示例。");
    }
    // 空白工作区在 00:00–04:00 启动时可能会被日报任务补出一条空的当日快照。
    // 它不包含任何用户任务，不应阻止首次载入示例；载入时会用示例历史日报替换它。
    let mut stmt = conn.prepare("SELECT payload_json FROM reports")?;
    let payloads = stmt
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    for payload in payloads {
        let parsed: ReportPayload = serde_json::from_str(&payload)
            .map_err(|_| anyhow!("工作台不是空的。请先在「设置 → 重置工作区」中清空数据，再载入示例。"))?;
        if !parsed.tasks.is_empty() {
            bail!("工作台不是空的。请先在「设置 → 重置工作区」中清空数据，再载入示例。");
        }
    }
    Ok(())
}

pub fn seed_demo(conn: &mut Connection, now: DateTime<Utc>) -> Result<SeedDemoResult> {
    assert_empty_workspace(conn)?;
    let tx = conn.transaction()?;
    // 通过上面的检查后，reports 里只可能是没有任务的空快照。
    tx.execute("DELETE FROM reports", [])?;
    let base = now - Duration::days(2);
    let mut sort_orders = std::collections::HashMap::new();
    let next_sort = |map: &mut std::collections::HashMap<&'static str, f64>, status: &'static str| -> f64 {
        let entry = map.entry(status).or_insert(0.0);
        *entry += 1024.0;
        *entry
    };

    // 待规划
    insert_demo_card(
        &tx,
        "整理 Python 笔记",
        "backlog",
        45 * 60,
        0,
        "normal",
        "把零散的例子归档成三份小抄：基础语法、常用库、踩坑记录。",
        1,
        4,
        next_sort(&mut sort_orders, "backlog"),
        base,
        now - Duration::hours(8),
        None,
    )?;
    insert_demo_card(
        &tx,
        "读完《纳瓦尔宝典》",
        "backlog",
        40 * 60,
        0,
        "low",
        "每天读一点，不赶进度。",
        2,
        6,
        next_sort(&mut sort_orders, "backlog"),
        base,
        now - Duration::days(1),
        None,
    )?;

    // 待办
    let math_card = insert_demo_card(
        &tx,
        "高数 · 极限与连续",
        "todo",
        60 * 60,
        0,
        "high",
        "先把导数定义和极限运算法则过一遍，再做 10 道题。",
        0,
        3,
        next_sort(&mut sort_orders, "todo"),
        base,
        now - Duration::minutes(35),
        None,
    )?;
    insert_demo_card(
        &tx,
        "概率论作业第 3 章",
        "todo",
        50 * 60,
        0,
        "normal",
        "第 3 章课后题，重点看条件概率与全概率公式。",
        2,
        5,
        next_sort(&mut sort_orders, "todo"),
        base,
        now - Duration::days(1),
        None,
    )?;

    // 进行中
    let words_card = insert_demo_card(
        &tx,
        "背单词 List 12",
        "doing",
        30 * 60,
        0,
        "high",
        "今天复习 Unit 3–4，完成 40 个词就收工。",
        2,
        4,
        next_sort(&mut sort_orders, "doing"),
        base,
        now - Duration::minutes(40),
        None,
    )?;

    // 已完成
    let reading_card = insert_demo_card(
        &tx,
        "阅读 30 页",
        "done",
        30 * 60,
        28 * 60,
        "normal",
        "睡前读完了 30 页。",
        1,
        1,
        next_sort(&mut sort_orders, "done"),
        base,
        now - Duration::hours(2),
        Some(now - Duration::hours(2)),
    )?;
    let plan_card = insert_demo_card(
        &tx,
        "晨间计划",
        "done",
        10 * 60,
        10 * 60,
        "low",
        "把今天最重要的三件事写下来。",
        1,
        1,
        next_sort(&mut sort_orders, "done"),
        base,
        now - Duration::hours(3),
        Some(now - Duration::hours(3)),
    )?;

    let today_business = business_date_string(now);
    insert_done_instance(&tx, reading_card, &today_business, now - Duration::hours(2), 30 * 60, 28 * 60)?;
    insert_done_instance(&tx, plan_card, &today_business, now - Duration::hours(3), 10 * 60, 10 * 60)?;

    // 给「高数」安排未来三天的 19:00 日程，用来展示提醒与重复规则展开
    let tomorrow = now.with_timezone(&Local).date_naive() + Duration::days(1);
    for offset in 0..3 {
        let date = tomorrow + Duration::days(offset);
        let start = local_date_time_utc(
            &date.format("%Y-%m-%d").to_string(),
            NaiveTime::from_hms_opt(19, 0, 0).unwrap(),
        )?;
        let instance_id = create_instance_tx(
            &tx,
            math_card,
            &business_date_string(start),
            start,
            start + Duration::minutes(60),
            60 * 60,
            "pending",
            now,
        )?;
        let _ = instance_id;
    }

    // 一个没有打开会话的 doing 卡片略显奇怪，但方便第一眼看到四列都有内容。
    // 当用户点击任意任务开始时，单进行中约束会自动把它移回待办。
    tx.execute(
        "UPDATE kanban_cards SET instance_id = (SELECT MAX(id) FROM task_instances WHERE card_id = ?1) WHERE id = ?2",
        params![words_card, words_card],
    )?;
    tx.commit()?;

    let reports = seed_reports(conn, now, 29)?;
    Ok(SeedDemoResult {
        seeded: true,
        message: format!("已载入示例：7 张任务卡、{reports} 份历史日报。"),
        cards: 7,
        reports,
    })
}

pub fn reset_workspace(conn: &mut Connection) -> Result<()> {
    let tx = conn.transaction()?;
    for table in [
        "sessions",
        "task_instances",
        "reminder_triggers",
        "card_activity",
        "kanban_cards",
        "reports",
        "documents",
    ] {
        tx.execute(&format!("DELETE FROM {table}"), [])?;
    }
    tx.execute("DELETE FROM settings WHERE key IN ('card_counter','demo.loaded')", [])?;
    tx.execute(
        "DELETE FROM sqlite_sequence WHERE name IN ('sessions','task_instances','kanban_cards','reports','documents','reminder_triggers','card_activity')",
        [],
    )?;
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrate;
    use crate::reporting::generate_report;

    #[test]
    fn seed_demo_can_replace_an_empty_automatic_report() {
        let mut conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        let now = Utc::now();
        let today = crate::util::business_date_string(now);
        // 模拟“空白工作区在凌晨启动后被自动补出一条空日报”的场景。
        generate_report(&mut conn, &today, now).unwrap();
        let seeded = seed_demo(&mut conn, now).unwrap();
        assert!(seeded.seeded);
        assert_eq!(seeded.cards, 7);
        assert_eq!(seeded.reports, 29);
        let report_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM reports", [], |row| row.get(0))
            .unwrap();
        assert_eq!(report_count, 29, "empty automatic report must be replaced");
    }
}
