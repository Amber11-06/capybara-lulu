use crate::models::{KanbanCard, Settings, SettingsPatch};
use anyhow::{Context, Result};
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;
use std::time::Duration;

pub const MIGRATION_001: &str = include_str!("../migrations/001_init.sql");

pub fn open_database(path: &Path) -> Result<Connection> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).with_context(|| format!("无法创建数据目录 {}", parent.display()))?;
    }
    let conn = Connection::open(path).with_context(|| format!("无法打开数据库 {}", path.display()))?;
    configure(&conn)?;
    migrate(&conn)?;
    seed_defaults(&conn)?;
    Ok(conn)
}

pub fn configure(conn: &Connection) -> Result<()> {
    conn.busy_timeout(Duration::from_secs(5))?;
    conn.pragma_update(None, "journal_mode", "WAL").ok();
    conn.pragma_update(None, "synchronous", "NORMAL").ok();
    conn.pragma_update(None, "foreign_keys", "ON")?;
    Ok(())
}

pub fn migrate(conn: &Connection) -> Result<()> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if version < 1 {
        conn.execute_batch(MIGRATION_001).context("执行 001_init.sql 失败")?;
        conn.pragma_update(None, "user_version", 1)?;
    }
    Ok(())
}

fn seed_defaults(conn: &Connection) -> Result<()> {
    let defaults = Settings::default();
    let pairs = [
        ("llm.base_url", defaults.llm_base_url),
        ("llm.model", defaults.llm_model),
        ("llm.api_key", defaults.llm_api_key),
        ("llm.pet_quips", if defaults.llm_pet_quips { "true" } else { "false" }.to_string()),
        ("remind.pre_minutes", defaults.pre_remind_minutes.to_string()),
        ("remind.end_minutes", defaults.end_remind_minutes.to_string()),
        ("remind.strong_delay_minutes", defaults.strong_delay_minutes.to_string()),
        ("timer.idle_threshold_seconds", defaults.idle_threshold_seconds.to_string()),
        ("card.prefix", defaults.card_prefix),
        ("pet.muted", if defaults.pet_muted { "true" } else { "false" }.to_string()),
        ("report.time", defaults.report_time),
        ("pet.current", "capybara-lulu".to_string()),
        ("pet.accent", "orange-hat".to_string()),
        ("app.first_run_done", "false".to_string()),
    ];
    for (key, value) in pairs {
        conn.execute(
            "INSERT OR IGNORE INTO settings(key, value) VALUES (?1, ?2)",
            params![key, value],
        )?;
    }
    Ok(())
}

pub fn get_setting(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row("SELECT value FROM settings WHERE key = ?1", params![key], |row| row.get(0))
        .optional()
        .ok()
        .flatten()
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn load_settings(conn: &Connection) -> Settings {
    let defaults = Settings::default();
    let text = |key: &str, fallback: &str| get_setting(conn, key).unwrap_or_else(|| fallback.to_string());
    let number = |key: &str, fallback: i64| -> i64 {
        get_setting(conn, key)
            .and_then(|value| value.parse::<i64>().ok())
            .unwrap_or(fallback)
    };
    Settings {
        llm_base_url: text("llm.base_url", &defaults.llm_base_url),
        llm_model: text("llm.model", &defaults.llm_model),
        llm_api_key: text("llm.api_key", &defaults.llm_api_key),
        llm_pet_quips: text("llm.pet_quips", "true") == "true",
        pre_remind_minutes: number("remind.pre_minutes", defaults.pre_remind_minutes).clamp(0, 240),
        end_remind_minutes: number("remind.end_minutes", defaults.end_remind_minutes).clamp(0, 120),
        strong_delay_minutes: number("remind.strong_delay_minutes", defaults.strong_delay_minutes).clamp(1, 180),
        idle_threshold_seconds: number("timer.idle_threshold_seconds", defaults.idle_threshold_seconds).clamp(30, 7200),
        card_prefix: {
            let value = text("card.prefix", &defaults.card_prefix);
            if value.trim().is_empty() {
                "ROOT".into()
            } else {
                value
            }
        },
        pet_muted: text("pet.muted", "false") == "true",
        report_time: text("report.time", &defaults.report_time),
    }
}

pub fn save_settings(conn: &Connection, settings: &Settings) -> Result<()> {
    let pairs = [
        ("llm.base_url", settings.llm_base_url.clone()),
        ("llm.model", settings.llm_model.clone()),
        ("llm.api_key", settings.llm_api_key.clone()),
        ("llm.pet_quips", if settings.llm_pet_quips { "true" } else { "false" }.to_string()),
        ("remind.pre_minutes", settings.pre_remind_minutes.to_string()),
        ("remind.end_minutes", settings.end_remind_minutes.to_string()),
        ("remind.strong_delay_minutes", settings.strong_delay_minutes.to_string()),
        ("timer.idle_threshold_seconds", settings.idle_threshold_seconds.to_string()),
        ("card.prefix", settings.card_prefix.clone()),
        ("pet.muted", if settings.pet_muted { "true" } else { "false" }.to_string()),
        ("report.time", settings.report_time.clone()),
    ];
    for (key, value) in pairs {
        set_setting(conn, key, &value)?;
    }
    Ok(())
}

pub fn apply_settings_patch(mut settings: Settings, patch: SettingsPatch) -> Result<Settings> {
    if let Some(value) = patch.llm_base_url {
        settings.llm_base_url = value.trim().trim_end_matches('/').to_string();
    }
    if let Some(value) = patch.llm_model {
        settings.llm_model = value.trim().to_string();
    }
    if let Some(value) = patch.llm_api_key {
        settings.llm_api_key = value.trim().to_string();
    }
    if let Some(value) = patch.llm_pet_quips {
        settings.llm_pet_quips = value;
    }
    if let Some(value) = patch.pre_remind_minutes {
        settings.pre_remind_minutes = value.clamp(0, 240);
    }
    if let Some(value) = patch.end_remind_minutes {
        settings.end_remind_minutes = value.clamp(0, 120);
    }
    if let Some(value) = patch.strong_delay_minutes {
        settings.strong_delay_minutes = value.clamp(1, 180);
    }
    if let Some(value) = patch.idle_threshold_seconds {
        settings.idle_threshold_seconds = value.clamp(30, 7200);
    }
    if let Some(value) = patch.card_prefix {
        let trimmed = value.trim().to_uppercase();
        if !trimmed.is_empty() {
            if !trimmed.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-') {
                return Err(anyhow::anyhow!("卡片前缀只能包含字母、数字、下划线和连字符"));
            }
            settings.card_prefix = trimmed;
        }
    }
    if let Some(value) = patch.pet_muted {
        settings.pet_muted = value;
    }
    if let Some(value) = patch.report_time {
        let trimmed = value.trim().to_string();
        if chrono::NaiveTime::parse_from_str(&trimmed, "%H:%M:%S").is_err() {
            return Err(anyhow::anyhow!("日报生成时间格式应为 HH:mm:ss"));
        }
        settings.report_time = trimmed;
    }
    Ok(settings)
}

/// 读取卡片，带来源文档名。仅匹配未删除卡片。
pub fn get_card(conn: &Connection, card_id: i64) -> Result<KanbanCard> {
    let card = conn
        .query_row(
            "SELECT c.id, c.code, c.title, c.status, c.assignee, c.subtask_done, c.subtask_total,
                    c.sort_order, c.planned_seconds, c.effective_seconds, c.priority, c.notes,
                    c.source_doc_id, d.filename, c.created_at, c.updated_at, c.completed_at
             FROM kanban_cards c
             LEFT JOIN documents d ON d.id = c.source_doc_id
             WHERE c.id = ?1 AND c.deleted_at IS NULL",
            params![card_id],
            map_card,
        )
        .optional()?;
    card.ok_or_else(|| anyhow::anyhow!("任务卡片不存在或已删除"))
}

pub fn map_card(row: &rusqlite::Row<'_>) -> rusqlite::Result<KanbanCard> {
    Ok(KanbanCard {
        id: row.get(0)?,
        code: row.get(1)?,
        title: row.get(2)?,
        status: row.get(3)?,
        assignee: row.get(4)?,
        subtask_done: row.get(5)?,
        subtask_total: row.get(6)?,
        sort_order: row.get(7)?,
        planned_seconds: row.get(8)?,
        effective_seconds: row.get(9)?,
        priority: row.get(10)?,
        notes: row.get(11)?,
        source_doc_id: row.get(12)?,
        source_doc_name: row.get(13)?,
        created_at: row.get(14)?,
        updated_at: row.get(15)?,
        completed_at: row.get(16)?,
    })
}

pub const CARD_SELECT: &str = "SELECT c.id, c.code, c.title, c.status, c.assignee, c.subtask_done, c.subtask_total,
       c.sort_order, c.planned_seconds, c.effective_seconds, c.priority, c.notes,
       c.source_doc_id, d.filename, c.created_at, c.updated_at, c.completed_at
FROM kanban_cards c
LEFT JOIN documents d ON d.id = c.source_doc_id";
