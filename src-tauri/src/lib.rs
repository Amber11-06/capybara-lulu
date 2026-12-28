mod board_ops;
mod commands;
mod db;
mod demo;
mod importing;
mod llm;
mod local_parser;
mod menu;
mod models;
mod parsers;
mod pet_ai;
mod platform;
mod recurrence;
mod reporting;
mod runtime;
mod scheduler;
mod state;
mod timer_ops;
mod util;

use anyhow::{anyhow, Result};
use chrono::Utc;
use state::AppState;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, Manager, PhysicalPosition, Position, WindowEvent};

fn position_pet_window(app: &AppHandle) -> Result<()> {
    let Some(window) = app.get_webview_window("pet") else {
        return Ok(());
    };
    let size = window.outer_size()?;
    let monitor = window.current_monitor().ok().flatten();
    let (x, y) = if let Some(monitor) = monitor {
        let work = monitor.work_area();
        let margin = (18.0 * monitor.scale_factor()) as i32;
        (
            work.position.x + work.size.width as i32 - size.width as i32 - margin,
            work.position.y + work.size.height as i32 - size.height as i32 - margin,
        )
    } else {
        let (_left, _top, right, bottom) = platform::work_area().unwrap_or((0, 0, 1440, 900));
        (right - size.width as i32 - 18, bottom - size.height as i32 - 18)
    };
    window.set_position(Position::Physical(PhysicalPosition::new(x, y)))?;
    // 默认点击穿透；由主进程根据前端上报的命中区域动态开启交互。
    let _ = window.set_ignore_cursor_events(true);
    Ok(())
}

/// 让工作台窗口默认居中于“桌宠左侧的可用区域”，避免桌宠常驻最前时挡住看板右下角。
fn position_board_window(app: &AppHandle) -> Result<()> {
    let Some(board) = app.get_webview_window("board") else {
        return Ok(());
    };
    let Some(pet) = app.get_webview_window("pet") else {
        return Ok(());
    };
    let board_size = board.outer_size()?;
    let pet_size = pet.outer_size()?;
    let Some(monitor) = board.current_monitor().ok().flatten().or(pet.current_monitor().ok().flatten()) else {
        return Ok(());
    };
    let work = monitor.work_area();
    let scale = monitor.scale_factor();
    let gap = (28.0 * scale) as i32;
    let edge_margin = (16.0 * scale) as i32;
    let available_width = work.size.width as i32 - pet_size.width as i32 - gap - edge_margin;
    if available_width < board_size.width as i32 {
        return Ok(());
    }
    let x = work.position.x + (available_width - board_size.width as i32).max(0) / 2;
    let y = work.position.y + (work.size.height as i32 - board_size.height as i32).max(0) / 2;
    board.set_position(Position::Physical(PhysicalPosition::new(x, y)))?;
    Ok(())
}

fn initialize(app: &tauri::App) -> Result<()> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| anyhow!("app_data_dir: {error}"))?;
    let db_path = data_dir.join("capybara-lulu.db");
    let mut conn = db::open_database(&db_path).map_err(|error| anyhow!("open_database: {error:#}"))?;
    timer_ops::recover_open_sessions(&mut conn, Utc::now())
        .map_err(|error| anyhow!("recover_open_sessions: {error:#}"))?;
    let settings = db::load_settings(&conn);
    let state = Arc::new(AppState::new(conn, settings, data_dir, db_path));
    app.manage(state.clone());
    state.attach(app.handle().clone());

    position_pet_window(app.handle()).map_err(|error| anyhow!("position_pet_window: {error:#}"))?;
    position_board_window(app.handle()).map_err(|error| anyhow!("position_board_window: {error:#}"))?;
    menu::setup_tray(app.handle()).map_err(|error| anyhow!("setup_tray: {error:#}"))?;

    // 首次启动时自动打开工作台，之后只保留桌宠常驻，避免遮挡桌面。
    let first_run = db::get_setting(&state.db.lock().unwrap(), "app.first_run_done")
        .map(|value| value != "true")
        .unwrap_or(true);
    if first_run {
        if let Some(board) = app.get_webview_window("board") {
            let _ = board.show();
            let _ = board.set_focus();
        }
        if let Ok(conn) = state.db.lock() {
            let _ = db::set_setting(&conn, "app.first_run_done", "true");
        }
    }

    runtime::spawn_cursor_watcher(state.clone());
    runtime::spawn_timer_loop(state.clone());
    scheduler::spawn_scheduler(state.clone());
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            initialize(app).map_err(|error| -> Box<dyn std::error::Error> { error.into() })?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            menu::handle_menu_event(app, event.id().as_ref());
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.app_handle().state::<Arc<AppState>>();
                if state.shutting_down.load(Ordering::SeqCst) {
                    return;
                }
                api.prevent_close();
                if window.label() != "pet" {
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::settings_get,
            commands::settings_update,
            commands::board_list,
            commands::board_create,
            commands::board_update,
            commands::board_move,
            commands::board_complete,
            commands::board_delete,
            commands::board_clear_done,
            commands::board_sort,
            commands::card_instances,
            commands::timer_state,
            commands::timer_start_instance,
            commands::timer_start_card,
            commands::timer_pause,
            commands::timer_resume,
            commands::timer_complete,
            commands::timer_add_manual,
            commands::documents_list,
            commands::import_document,
            commands::import_confirm,
            commands::report_list,
            commands::report_get,
            commands::pet_ready,
            commands::pet_get_mood,
            commands::pet_update_hit_regions,
            commands::pet_set_dragging,
            commands::pet_open_board,
            commands::consume_pending_focus,
            commands::pet_context_menu,
            commands::pet_chat,
            commands::pet_quip,
            commands::pet_bubble_ack,
            commands::pet_bubble_action,
            commands::reminder_ready,
            commands::reminder_ack,
            commands::reminder_action,
            commands::window_hide,
            commands::window_minimize,
            commands::window_start_drag,
            commands::seed_demo,
            commands::reset_workspace,
        ])
        .run(tauri::generate_context!())
        .expect("启动水豚噜噜时出错");
}
