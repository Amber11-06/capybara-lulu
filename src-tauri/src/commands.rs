use crate::board_ops;
use crate::db;
use crate::demo;
use crate::importing;
use crate::menu;
use crate::models::*;
use crate::pet_ai;
use crate::reporting;
use crate::state::AppState;
use crate::timer_ops;
use crate::util::{format_duration_zh, now_utc};
use anyhow::{anyhow, bail, Result};
use chrono::Utc;
use rusqlite::Connection;
use serde_json::json;
use std::path::PathBuf;
use std::sync::{Arc, MutexGuard};
use tauri::{Manager, State};

fn lock_db(state: &AppState) -> Result<MutexGuard<'_, Connection>> {
    state
        .db
        .lock()
        .map_err(|_| anyhow!("数据库正忙，请稍后再试"))
}

fn celebrate(state: &AppState, card_id: i64, title: &str, body: String, instance_id: Option<i64>) {
    state.emit_event(
        "pet:celebrate",
        json!({"cardId": card_id, "title": title}),
    );
    let mut bubble = PetBubble::info(format!("「{title}」完成啦"), body);
    bubble.kind = "done".into();
    bubble.action = Some("open-task".into());
    bubble.action_label = Some("查看".into());
    bubble.card_id = Some(card_id);
    bubble.instance_id = instance_id;
    state.emit_bubble(bubble);
}

fn broadcast_timer_and_mood(state: &AppState) {
    state.emit_timer();
    state.emit_mood();
}

fn do_start_instance(state: &AppState, instance_id: i64, switch_running: bool) -> Result<TimerStartResult> {
    let outcome = {
        let mut conn = lock_db(state)?;
        timer_ops::start_instance(&mut conn, instance_id, switch_running)?
    };
    if outcome.conflict.is_none() {
        state.emit_board_changed();
        broadcast_timer_and_mood(state);
    }
    let timer = state.timer_state()?;
    Ok(TimerStartResult {
        state: timer,
        conflict: outcome.conflict,
    })
}

fn do_start_card(state: &AppState, card_id: i64, switch_running: bool) -> Result<TimerStartResult> {
    let outcome = {
        let mut conn = lock_db(state)?;
        timer_ops::start_card(&mut conn, card_id, switch_running)?
    };
    if outcome.conflict.is_none() {
        state.emit_board_changed();
        broadcast_timer_and_mood(state);
    }
    let timer = state.timer_state()?;
    Ok(TimerStartResult {
        state: timer,
        conflict: outcome.conflict,
    })
}

#[tauri::command]
pub fn app_info(state: State<'_, Arc<AppState>>) -> ApiResponse<AppInfo> {
    ApiResponse::ok(AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        db_path: state.db_path.to_string_lossy().to_string(),
        data_dir: state.data_dir.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn settings_get(state: State<'_, Arc<AppState>>) -> ApiResponse<Settings> {
    ApiResponse::ok(state.settings.read().map(|value| value.clone()).unwrap_or_default())
}

#[tauri::command]
pub fn settings_update(state: State<'_, Arc<AppState>>, patch: SettingsPatch) -> ApiResponse<Settings> {
    let result = (|| -> Result<Settings> {
        let current = state
            .settings
            .read()
            .map_err(|_| anyhow!("设置不可用"))?
            .clone();
        let next = db::apply_settings_patch(current, patch)?;
        {
            let conn = lock_db(&state)?;
            db::save_settings(&conn, &next)?;
        }
        *state.settings.write().map_err(|_| anyhow!("设置锁不可用"))? = next.clone();
        state.emit_event("settings:changed", next.clone());
        state.emit_event("pet:mute", json!({"muted": next.pet_muted}));
        if let Some(app) = state.app_handle() {
            crate::menu::refresh_tray_menu(app, next.pet_muted);
        }
        Ok(next)
    })();
    match result {
        Ok(settings) => ApiResponse::ok(settings),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn board_list(state: State<'_, Arc<AppState>>, filter: Option<BoardFilter>) -> ApiResponse<BoardData> {
    let result = (|| -> Result<BoardData> {
        let conn = lock_db(&state)?;
        board_ops::list_cards(&conn, filter.as_ref(), Utc::now())
    })();
    match result {
        Ok(data) => ApiResponse::ok(data),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn board_create(state: State<'_, Arc<AppState>>, input: BoardCreateInput) -> ApiResponse<KanbanCard> {
    let result = (|| -> Result<KanbanCard> {
        let card = {
            let mut conn = lock_db(&state)?;
            board_ops::create_card(&mut conn, &input)?
        };
        state.emit_board_changed();
        broadcast_timer_and_mood(&state);
        Ok(card)
    })();
    match result {
        Ok(card) => ApiResponse::ok(card),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn board_update(state: State<'_, Arc<AppState>>, input: BoardUpdateInput) -> ApiResponse<KanbanCard> {
    let result = (|| -> Result<KanbanCard> {
        let card = {
            let mut conn = lock_db(&state)?;
            board_ops::update_card(&mut conn, &input)?
        };
        state.emit_board_changed();
        state.emit_timer();
        Ok(card)
    })();
    match result {
        Ok(card) => ApiResponse::ok(card),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn board_move(state: State<'_, Arc<AppState>>, input: BoardMoveInput) -> ApiResponse<BoardMoveResult> {
    let result = (|| -> Result<BoardMoveResult> {
        let outcome = {
            let mut conn = lock_db(&state)?;
            board_ops::move_card(&mut conn, &input)?
        };
        if outcome.conflict.is_some() {
            let timer = state.timer_state()?;
            return Ok(BoardMoveResult {
                card: None,
                conflict: outcome.conflict,
                started: false,
                timer,
            });
        }
        state.emit_board_changed();
        broadcast_timer_and_mood(&state);
        let card = {
            let conn = lock_db(&state)?;
            db::get_card(&conn, input.id).ok()
        };
        if outcome.just_completed {
            if let Some(card) = card.as_ref() {
                let body = if card.effective_seconds > 0 {
                    format!("有效专注 {} · 干得漂亮", format_duration_zh(card.effective_seconds))
                } else {
                    "已移入已完成 · 今天也向前一步".into()
                };
                celebrate(&state, card.id, &card.title, body, None);
            }
        }
        let timer = state.timer_state()?;
        Ok(BoardMoveResult {
            card,
            conflict: None,
            started: outcome.started,
            timer,
        })
    })();
    match result {
        Ok(value) => ApiResponse::ok(value),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn board_complete(state: State<'_, Arc<AppState>>, card_id: i64) -> ApiResponse<BoardCompleteResult> {
    let result = (|| -> Result<BoardCompleteResult> {
        let outcome = {
            let mut conn = lock_db(&state)?;
            board_ops::complete_card(&mut conn, card_id)?
        };
        state.emit_board_changed();
        broadcast_timer_and_mood(&state);
        let card = {
            let conn = lock_db(&state)?;
            db::get_card(&conn, card_id).ok()
        };
        if outcome.just_completed {
            if let Some(card) = card.as_ref() {
                let body = if card.effective_seconds > 0 {
                    format!("有效专注 {} · 干得漂亮", format_duration_zh(card.effective_seconds))
                } else {
                    "已移入已完成 · 今天也向前一步".into()
                };
                celebrate(&state, card.id, &card.title, body, None);
            }
        }
        let timer = state.timer_state()?;
        Ok(BoardCompleteResult { card, timer })
    })();
    match result {
        Ok(value) => ApiResponse::ok(value),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn board_delete(state: State<'_, Arc<AppState>>, card_id: i64) -> ApiResponse<serde_json::Value> {
    let result = (|| -> Result<serde_json::Value> {
        {
            let mut conn = lock_db(&state)?;
            board_ops::delete_card(&mut conn, card_id)?;
        }
        state.emit_board_changed();
        Ok(json!({"deleted": true}))
    })();
    match result {
        Ok(value) => ApiResponse::ok(value),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn board_clear_done(state: State<'_, Arc<AppState>>) -> ApiResponse<i64> {
    let result = (|| -> Result<i64> {
        let count = {
            let mut conn = lock_db(&state)?;
            board_ops::clear_done(&mut conn)?
        };
        state.emit_board_changed();
        Ok(count)
    })();
    match result {
        Ok(count) => ApiResponse::ok(count),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn board_sort(state: State<'_, Arc<AppState>>, status: String) -> ApiResponse<BoardData> {
    let result = (|| -> Result<BoardData> {
        {
            let mut conn = lock_db(&state)?;
            board_ops::sort_status(&mut conn, &status)?;
        }
        state.emit_board_changed();
        let conn = lock_db(&state)?;
        board_ops::list_cards(&conn, None, Utc::now())
    })();
    match result {
        Ok(data) => ApiResponse::ok(data),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn card_instances(state: State<'_, Arc<AppState>>, card_id: i64) -> ApiResponse<Vec<ScheduleInstance>> {
    let result = (|| -> Result<Vec<ScheduleInstance>> {
        let conn = lock_db(&state)?;
        board_ops::card_instances(&conn, card_id)
    })();
    match result {
        Ok(data) => ApiResponse::ok(data),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

// ---------------------------------------------------------------------------
// Timer
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn timer_state(state: State<'_, Arc<AppState>>) -> ApiResponse<TimerState> {
    match state.timer_state() {
        Ok(timer) => ApiResponse::ok(timer),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn timer_start_instance(
    state: State<'_, Arc<AppState>>,
    instance_id: i64,
    switch_running: bool,
) -> ApiResponse<TimerStartResult> {
    match do_start_instance(&state, instance_id, switch_running) {
        Ok(result) => ApiResponse::ok(result),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn timer_start_card(
    state: State<'_, Arc<AppState>>,
    card_id: i64,
    switch_running: bool,
) -> ApiResponse<TimerStartResult> {
    match do_start_card(&state, card_id, switch_running) {
        Ok(result) => ApiResponse::ok(result),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn timer_pause(state: State<'_, Arc<AppState>>) -> ApiResponse<TimerState> {
    let result = (|| -> Result<TimerState> {
        {
            let mut conn = lock_db(&state)?;
            timer_ops::pause_active(&mut conn)?;
        }
        state.emit_board_changed();
        broadcast_timer_and_mood(&state);
        state.timer_state()
    })();
    match result {
        Ok(timer) => ApiResponse::ok(timer),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn timer_resume(state: State<'_, Arc<AppState>>) -> ApiResponse<TimerState> {
    let result = (|| -> Result<TimerState> {
        {
            let mut conn = lock_db(&state)?;
            timer_ops::resume_active(&mut conn)?;
        }
        state.emit_board_changed();
        broadcast_timer_and_mood(&state);
        state.timer_state()
    })();
    match result {
        Ok(timer) => ApiResponse::ok(timer),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn timer_complete(state: State<'_, Arc<AppState>>) -> ApiResponse<TimerState> {
    let result = (|| -> Result<TimerState> {
        let outcome = {
            let mut conn = lock_db(&state)?;
            timer_ops::complete_active(&mut conn)?
        };
        state.emit_board_changed();
        broadcast_timer_and_mood(&state);
        let body = format!(
            "有效专注 {} · 自律 +1",
            format_duration_zh(outcome.effective_seconds)
        );
        celebrate(
            &state,
            outcome.card_id,
            &outcome.card_title,
            body,
            Some(outcome.instance_id),
        );
        state.timer_state()
    })();
    match result {
        Ok(timer) => ApiResponse::ok(timer),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn timer_add_manual(
    state: State<'_, Arc<AppState>>,
    card_id: i64,
    minutes: i64,
    note: String,
) -> ApiResponse<TimerState> {
    let result = (|| -> Result<TimerState> {
        {
            let mut conn = lock_db(&state)?;
            timer_ops::add_manual(&mut conn, card_id, minutes, &note)?;
        }
        state.emit_board_changed();
        broadcast_timer_and_mood(&state);
        state.timer_state()
    })();
    match result {
        Ok(timer) => ApiResponse::ok(timer),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn documents_list(state: State<'_, Arc<AppState>>) -> ApiResponse<Vec<DocumentSummary>> {
    let result = (|| -> Result<Vec<DocumentSummary>> {
        let conn = lock_db(&state)?;
        importing::documents_list(&conn)
    })();
    match result {
        Ok(docs) => ApiResponse::ok(docs),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

async fn analyze_import(state: Arc<AppState>, file_path: String) -> Result<ImportResult> {
    // 文件选择器返回的路径可能带引号或多余空格
    let path = PathBuf::from(file_path.trim().trim_matches('"'));
    if !path.exists() {
        bail!("找不到文件：{}", path.display());
    }
    let settings = state.settings.read().map_err(|_| anyhow!("设置不可用"))?.clone();
    let (parsed, tasks, used_llm, warnings) =
        importing::analyze_document(&path, &settings, now_utc()).await?;
    let filename = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("未命名文档")
        .to_string();
    let conn = lock_db(&state)?;
    importing::finish_import_result(
        &conn,
        &filename,
        &parsed.mime,
        &parsed.raw_text,
        tasks,
        used_llm,
        warnings,
    )
}

#[tauri::command]
pub async fn import_document(
    state: State<'_, Arc<AppState>>,
    file_path: String,
) -> std::result::Result<ApiResponse<ImportResult>, String> {
    let state = state.inner().clone();
    Ok(match analyze_import(state, file_path).await {
        Ok(result) => ApiResponse::ok(result),
        Err(error) => ApiResponse::err(error.to_string(), None),
    })
}

#[tauri::command]
pub fn import_confirm(
    state: State<'_, Arc<AppState>>,
    doc_id: Option<i64>,
    tasks: Vec<DraftTask>,
) -> ApiResponse<ImportConfirmResult> {
    let result = (|| -> Result<ImportConfirmResult> {
        let outcome = {
            let mut conn = lock_db(&state)?;
            importing::confirm_import(&mut conn, doc_id, tasks, Utc::now())?
        };
        state.emit_board_changed();
        Ok(outcome)
    })();
    match result {
        Ok(value) => ApiResponse::ok(value),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn report_list(state: State<'_, Arc<AppState>>, days: i64) -> ApiResponse<Vec<ReportListItem>> {
    let result = (|| -> Result<Vec<ReportListItem>> {
        let conn = lock_db(&state)?;
        reporting::list_reports(&conn, days, Utc::now())
    })();
    match result {
        Ok(items) => ApiResponse::ok(items),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn report_get(state: State<'_, Arc<AppState>>, date: String) -> ApiResponse<Option<ReportPayload>> {
    let result = (|| -> Result<Option<ReportPayload>> {
        let conn = lock_db(&state)?;
        reporting::get_report(&conn, &date)
    })();
    match result {
        Ok(payload) => ApiResponse::ok(payload),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

// ---------------------------------------------------------------------------
// Pet
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn pet_ready(state: State<'_, Arc<AppState>>) -> ApiResponse<PetReady> {
    ApiResponse::ok(state.pet_ready())
}

#[tauri::command]
pub fn pet_get_mood(state: State<'_, Arc<AppState>>) -> ApiResponse<String> {
    ApiResponse::ok(state.active_mood())
}

#[tauri::command]
pub fn pet_update_hit_regions(
    state: State<'_, Arc<AppState>>,
    regions: Vec<HitRegion>,
) -> ApiResponse<bool> {
    let sanitized: Vec<HitRegion> = regions
        .into_iter()
        .filter(|region| {
            region.width > 0.0
                && region.height > 0.0
                && region.x.is_finite()
                && region.y.is_finite()
                && region.width.is_finite()
                && region.height.is_finite()
                && region.width < 4000.0
                && region.height < 4000.0
        })
        .take(32)
        .collect();
    state.set_hit_regions(sanitized);
    ApiResponse::ok(true)
}

#[tauri::command]
pub fn pet_set_dragging(state: State<'_, Arc<AppState>>, dragging: bool) -> ApiResponse<bool> {
    state.dragging.store(dragging, std::sync::atomic::Ordering::SeqCst);
    if let Some(app) = state.app_handle() {
        if let Some(window) = app.get_webview_window("pet") {
            if dragging {
                let _ = window.set_ignore_cursor_events(false);
            }
        }
    }
    ApiResponse::ok(true)
}

#[tauri::command]
pub fn pet_open_board(
    state: State<'_, Arc<AppState>>,
    request: OpenBoardRequest,
) -> ApiResponse<bool> {
    state.open_board(request);
    ApiResponse::ok(true)
}

#[tauri::command]
pub fn consume_pending_focus(state: State<'_, Arc<AppState>>) -> ApiResponse<Option<FocusRequest>> {
    ApiResponse::ok(state.take_focus())
}

#[tauri::command]
pub fn pet_context_menu(state: State<'_, Arc<AppState>>) -> ApiResponse<bool> {
    match menu::show_pet_context_menu(&state) {
        Ok(_) => ApiResponse::ok(true),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub async fn pet_chat(
    state: State<'_, Arc<AppState>>,
    messages: Vec<LlmMessage>,
) -> Result<ApiResponse<String>, String> {
    let state = state.inner().clone();
    match pet_ai::chat(&state, messages).await {
        Ok(reply) => Ok(ApiResponse::ok(reply)),
        Err(error) => Ok(ApiResponse::err(error.to_string(), None)),
    }
}

#[tauri::command]
pub async fn pet_quip(
    state: State<'_, Arc<AppState>>,
    kind: String,
    title: Option<String>,
) -> Result<ApiResponse<String>, String> {
    let state = state.inner().clone();
    match pet_ai::quip(&state, &kind, title.as_deref()).await {
        Ok(line) => Ok(ApiResponse::ok(line)),
        Err(error) => Ok(ApiResponse::err(error.to_string(), None)),
    }
}

#[tauri::command]
pub fn pet_bubble_ack(state: State<'_, Arc<AppState>>, bubble_id: String) -> ApiResponse<bool> {
    state.ack_bubble(&bubble_id);
    ApiResponse::ok(true)
}

#[tauri::command]
pub fn pet_bubble_action(
    state: State<'_, Arc<AppState>>,
    bubble_id: String,
    action_type: String,
    card_id: Option<i64>,
    instance_id: Option<i64>,
) -> ApiResponse<BubbleActionResult> {
    state.ack_bubble(&bubble_id);
    let result = (|| -> Result<BubbleActionResult> {
        match action_type.as_str() {
            "start" => {
                let timer = if let Some(instance_id) = instance_id {
                    do_start_instance(&state, instance_id, true)?.state
                } else if let Some(card_id) = card_id {
                    do_start_card(&state, card_id, true)?.state
                } else {
                    bail!("这条提醒没有关联任务");
                };
                Ok(BubbleActionResult {
                    state: Some(timer),
                    message: None,
                })
            }
            "open-task" => {
                if let Some(card_id) = card_id {
                    state.open_board(OpenBoardRequest {
                        task_id: Some(card_id),
                        view: Some("board".into()),
                        date: None,
                    });
                    Ok(BubbleActionResult {
                        state: None,
                        message: None,
                    })
                } else {
                    bail!("这条提醒没有关联任务");
                }
            }
            "open-report" => {
                state.open_board(OpenBoardRequest {
                    task_id: None,
                    view: Some("report".into()),
                    date: None,
                });
                Ok(BubbleActionResult {
                    state: None,
                    message: None,
                })
            }
            "dismiss" => Ok(BubbleActionResult {
                state: None,
                message: None,
            }),
            other => bail!("未知的气泡操作：{other}"),
        }
    })();
    match result {
        Ok(value) => ApiResponse::ok(value),
        Err(error) => {
            let mut bubble = PetBubble::info("操作没有完成", error.to_string());
            bubble.kind = "info".into();
            state.emit_bubble(bubble);
            ApiResponse::err(error.to_string(), None)
        }
    }
}

// ---------------------------------------------------------------------------
// Reminder window
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn reminder_ready(state: State<'_, Arc<AppState>>) -> ApiResponse<Option<ReminderPayload>> {
    ApiResponse::ok(state.pending_reminder())
}

#[tauri::command]
pub fn reminder_ack(state: State<'_, Arc<AppState>>, id: String) -> ApiResponse<bool> {
    state.ack_reminder(&id);
    ApiResponse::ok(true)
}

#[tauri::command]
pub fn reminder_action(
    state: State<'_, Arc<AppState>>,
    action_type: String,
    instance_id: Option<i64>,
) -> ApiResponse<serde_json::Value> {
    let result = (|| -> Result<serde_json::Value> {
        match action_type.as_str() {
            "start" => {
                let instance_id = instance_id.ok_or_else(|| anyhow!("这条强提醒没有关联日程"))?;
                let timer = do_start_instance(&state, instance_id, true)?.state;
                state.hide_reminder_window();
                if let Ok(mut pending) = state.pending_reminder.lock() {
                    *pending = None;
                }
                Ok(json!({"timer": timer}))
            }
            "dismiss" => {
                state.hide_reminder_window();
                if let Ok(mut pending) = state.pending_reminder.lock() {
                    *pending = None;
                }
                Ok(json!({"timer": null}))
            }
            other => bail!("未知的提醒操作：{other}"),
        }
    })();
    match result {
        Ok(value) => ApiResponse::ok(value),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

// ---------------------------------------------------------------------------
// Window helpers
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn window_hide(state: State<'_, Arc<AppState>>, label: String) -> ApiResponse<bool> {
    if label != "board" && label != "reminder" {
        return ApiResponse::err("只能隐藏工作台或提醒窗口", None);
    }
    if let Some(app) = state.app_handle() {
        if let Some(window) = app.get_webview_window(&label) {
            let _ = window.hide();
            return ApiResponse::ok(true);
        }
    }
    ApiResponse::err("窗口不存在", None)
}

#[tauri::command]
pub fn window_minimize(state: State<'_, Arc<AppState>>, label: String) -> ApiResponse<bool> {
    if label != "board" {
        return ApiResponse::err("只能最小化工作台窗口", None);
    }
    if let Some(app) = state.app_handle() {
        if let Some(window) = app.get_webview_window(&label) {
            let _ = window.minimize();
            return ApiResponse::ok(true);
        }
    }
    ApiResponse::err("窗口不存在", None)
}

#[tauri::command]
pub fn window_start_drag(state: State<'_, Arc<AppState>>, label: String) -> ApiResponse<bool> {
    if !["board", "reminder"].contains(&label.as_str()) {
        return ApiResponse::err("不支持拖动这个窗口", None);
    }
    if let Some(app) = state.app_handle() {
        if let Some(window) = app.get_webview_window(&label) {
            if let Err(error) = window.start_dragging() {
                return ApiResponse::err(format!("无法开始拖动：{error}"), None);
            }
            return ApiResponse::ok(true);
        }
    }
    ApiResponse::err("窗口不存在", None)
}

// ---------------------------------------------------------------------------
// Demo data / reset
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn seed_demo(state: State<'_, Arc<AppState>>) -> ApiResponse<SeedDemoResult> {
    let result = (|| -> Result<SeedDemoResult> {
        let outcome = {
            let mut conn = lock_db(&state)?;
            let now = Utc::now();
            let outcome = demo::seed_demo(&mut conn, now)?;
            timer_ops::recover_open_sessions(&mut conn, now).ok();
            outcome
        };
        state.emit_board_changed();
        broadcast_timer_and_mood(&state);
        Ok(outcome)
    })();
    match result {
        Ok(value) => ApiResponse::ok(value),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}

#[tauri::command]
pub fn reset_workspace(state: State<'_, Arc<AppState>>) -> ApiResponse<serde_json::Value> {
    let result = (|| -> Result<serde_json::Value> {
        {
            let mut conn = lock_db(&state)?;
            demo::reset_workspace(&mut conn)?;
        }
        state.clear_bubbles();
        if let Ok(mut pending) = state.pending_reminder.lock() {
            *pending = None;
        }
        state.hide_reminder_window();
        state.emit_board_changed();
        broadcast_timer_and_mood(&state);
        Ok(json!({"reset": true}))
    })();
    match result {
        Ok(value) => ApiResponse::ok(value),
        Err(error) => ApiResponse::err(error.to_string(), None),
    }
}
