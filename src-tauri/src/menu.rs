use crate::models::{OpenBoardRequest, SettingsPatch};
use crate::state::AppState;
use crate::timer_ops;
use anyhow::{anyhow, Result};
use serde_json::json;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Runtime};

pub const MENU_OPEN_BOARD: &str = "menu_open_board";
pub const MENU_CHAT: &str = "menu_chat";
pub const MENU_TOGGLE_TIMER: &str = "menu_toggle_timer";
pub const MENU_TOGGLE_MUTE: &str = "menu_toggle_mute";
pub const MENU_QUIT: &str = "menu_quit";
pub const TRAY_ID: &str = "lulu-tray";

fn mute_label(muted: bool) -> &'static str {
    if muted {
        "取消静音"
    } else {
        "静音提醒"
    }
}

fn active_timer_label(state: &AppState) -> &'static str {
    let active = state
        .db
        .lock()
        .ok()
        .and_then(|conn| timer_ops::get_active(&conn).ok().flatten());
    match active.map(|item| item.state) {
        Some(value) if value == "running" => "暂停计时",
        Some(value) if value == "paused" => "继续计时",
        _ => "开始计时",
    }
}

pub fn build_tray_menu<R: Runtime>(app: &AppHandle<R>, muted: bool) -> Result<Menu<R>> {
    let open = MenuItem::with_id(app, MENU_OPEN_BOARD, "打开工作台", true, None::<&str>)?;
    let chat = MenuItem::with_id(app, MENU_CHAT, "和噜噜聊聊", true, None::<&str>)?;
    let timer = MenuItem::with_id(app, MENU_TOGGLE_TIMER, "开始 / 暂停计时", true, None::<&str>)?;
    let mute = MenuItem::with_id(app, MENU_TOGGLE_MUTE, mute_label(muted), true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, MENU_QUIT, "退出水豚噜噜", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &chat, &timer, &mute, &separator, &quit])?;
    Ok(menu)
}

pub fn setup_tray<R: Runtime>(app: &AppHandle<R>) -> Result<()> {
    let muted = app
        .try_state::<Arc<AppState>>()
        .map(|state| state.settings.read().map(|value| value.pet_muted).unwrap_or(false))
        .unwrap_or(false);
    let menu = build_tray_menu(app, muted)?;
    let icon = app
        .default_window_icon()
        .cloned()
        .ok_or_else(|| anyhow!("缺少应用图标"))?;
    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .tooltip("水豚噜噜 · 桌面陪伴")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            handle_menu_event(app, event.id().as_ref());
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(state) = app.try_state::<Arc<AppState>>() {
                    state.open_board(OpenBoardRequest::default());
                }
            }
        })
        .build(app)?;
    Ok(())
}

pub fn refresh_tray_menu<R: Runtime>(app: &AppHandle<R>, muted: bool) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return };
    if let Ok(menu) = build_tray_menu(app, muted) {
        let _ = tray.set_menu(Some(menu));
    }
}

pub fn show_pet_context_menu(state: &AppState) -> Result<()> {
    let app = state
        .app_handle()
        .ok_or_else(|| anyhow!("主进程尚未准备好"))?;
    let muted = state.settings.read().map(|value| value.pet_muted).unwrap_or(false);
    let open = MenuItem::with_id(app, MENU_OPEN_BOARD, "打开工作台", true, None::<&str>)?;
    let chat = MenuItem::with_id(app, MENU_CHAT, "和噜噜聊聊", true, None::<&str>)?;
    let timer = MenuItem::with_id(
        app,
        MENU_TOGGLE_TIMER,
        active_timer_label(state),
        true,
        None::<&str>,
    )?;
    let mute = MenuItem::with_id(app, MENU_TOGGLE_MUTE, mute_label(muted), true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, MENU_QUIT, "退出水豚噜噜", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &chat, &timer, &mute, &separator, &quit])?;
    let window = app
        .get_webview_window("pet")
        .ok_or_else(|| anyhow!("桌宠窗口不存在"))?;
    window.popup_menu(&menu)?;
    Ok(())
}

pub fn handle_menu_event<R: Runtime>(app: &AppHandle<R>, id: &str) {
    let Some(state) = app.try_state::<Arc<AppState>>() else { return };
    match id {
        MENU_OPEN_BOARD => {
            state.open_board(OpenBoardRequest::default());
        }
        MENU_CHAT => {
            state.open_board(OpenBoardRequest {
                task_id: None,
                view: Some("chat".into()),
                date: None,
            });
        }
        MENU_TOGGLE_TIMER => {
            toggle_timer(&state);
        }
        MENU_TOGGLE_MUTE => {
            toggle_mute(app, &state);
        }
        MENU_QUIT => {
            state.shutting_down.store(true, Ordering::SeqCst);
            state.checkpoint_timer();
            app.exit(0);
        }
        _ => {}
    }
}

fn toggle_timer(state: &AppState) {
    let active = state
        .db
        .lock()
        .ok()
        .and_then(|conn| timer_ops::get_active(&conn).ok().flatten());
    match active.map(|item| item.state) {
        Some(value) if value == "running" => {
            if let Ok(mut conn) = state.db.lock() {
                if timer_ops::pause_active(&mut conn).is_ok() {
                    drop(conn);
                    state.emit_board_changed();
                    state.emit_timer();
                    state.emit_mood();
                }
            }
        }
        Some(value) if value == "paused" => {
            if let Ok(mut conn) = state.db.lock() {
                if timer_ops::resume_active(&mut conn).is_ok() {
                    drop(conn);
                    state.emit_board_changed();
                    state.emit_timer();
                    state.emit_mood();
                }
            }
        }
        _ => {
            state.open_board(OpenBoardRequest {
                task_id: None,
                view: Some("focus".into()),
                date: None,
            });
        }
    }
}

fn toggle_mute<R: Runtime>(app: &AppHandle<R>, state: &AppState) {
    let current = state.settings.read().map(|value| value.clone()).unwrap_or_default();
    let muted = !current.pet_muted;
    let patch = SettingsPatch {
        pet_muted: Some(muted),
        ..Default::default()
    };
    let next = match crate::db::apply_settings_patch(current, patch) {
        Ok(next) => next,
        Err(_) => return,
    };
    if let Ok(conn) = state.db.lock() {
        if crate::db::save_settings(&conn, &next).is_err() {
            return;
        }
    }
    if let Ok(mut settings) = state.settings.write() {
        *settings = next.clone();
    }
    state.emit_event("settings:changed", next.clone());
    state.emit_event("pet:mute", json!({"muted": next.pet_muted}));
    refresh_tray_menu(app, next.pet_muted);
    let bubble = crate::models::PetBubble::info(
        if muted { "已静音" } else { "已取消静音" },
        if muted {
            "提醒气泡和强提醒仍会出现，只会关闭系统通知。"
        } else {
            "系统通知已恢复。"
        },
    );
    state.emit_bubble(bubble);
}
