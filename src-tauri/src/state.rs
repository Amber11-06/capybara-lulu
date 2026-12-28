use crate::models::{
    FocusRequest, HitRegion, OpenBoardRequest, PetBubble, PetReady, ReminderPayload, Settings,
    TimerState,
};
use crate::timer_ops;
use anyhow::Result;
use chrono::{Timelike, Utc};
use rusqlite::Connection;
use serde::Serialize;
use serde_json::json;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Mutex, OnceLock, RwLock};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

pub struct AppState {
    pub db: Mutex<Connection>,
    pub settings: RwLock<Settings>,
    pub app: OnceLock<AppHandle>,
    pub hit_regions: Mutex<Vec<HitRegion>>,
    pub cursor_inside: AtomicBool,
    pub dragging: AtomicBool,
    pub pending_focus: Mutex<Option<FocusRequest>>,
    pub pending_reminder: Mutex<Option<ReminderPayload>>,
    pub bubbles: Mutex<Vec<PetBubble>>,
    pub shutting_down: AtomicBool,
    pub data_dir: PathBuf,
    pub db_path: PathBuf,
}

impl AppState {
    pub fn new(conn: Connection, settings: Settings, data_dir: PathBuf, db_path: PathBuf) -> Self {
        Self {
            db: Mutex::new(conn),
            settings: RwLock::new(settings),
            app: OnceLock::new(),
            hit_regions: Mutex::new(Vec::new()),
            cursor_inside: AtomicBool::new(false),
            dragging: AtomicBool::new(false),
            pending_focus: Mutex::new(None),
            pending_reminder: Mutex::new(None),
            bubbles: Mutex::new(Vec::new()),
            shutting_down: AtomicBool::new(false),
            data_dir,
            db_path,
        }
    }

    pub fn attach(&self, app: AppHandle) {
        let _ = self.app.set(app);
    }

    pub fn app_handle(&self) -> Option<&AppHandle> {
        self.app.get()
    }

    pub fn emit_event<T: Serialize + Clone>(&self, event: &str, payload: T) {
        if let Some(app) = self.app.get() {
            let _ = app.emit(event, payload);
        }
    }

    pub fn emit_board_changed(&self) {
        self.emit_event("board:changed", json!({}));
    }

    pub fn emit_timer(&self) {
        let timer = self.timer_state();
        if let Ok(timer) = timer {
            self.emit_event("timer:tick", timer);
        }
    }

    pub fn timer_state(&self) -> Result<TimerState> {
        let conn = self.db.lock().unwrap();
        timer_ops::build_timer_state(&conn, Utc::now())
    }

    pub fn active_mood(&self) -> String {
        let active = {
            let conn = match self.db.lock() {
                Ok(conn) => conn,
                Err(_) => return "idle".into(),
            };
            timer_ops::get_active(&conn).ok().flatten()
        };
        if let Some(active) = active {
            return match active.state.as_str() {
                "running" => "focus".into(),
                "paused" => "paused".into(),
                _ => "idle".into(),
            };
        }
        let hour = Utc::now().with_timezone(&chrono::Local).hour();
        if hour >= 23 || hour < 8 {
            "sleep".into()
        } else {
            "idle".into()
        }
    }

    pub fn emit_mood(&self) {
        self.emit_event("pet:mood", self.active_mood());
    }

    pub fn emit_bubble(&self, bubble: PetBubble) {
        if let Ok(mut inbox) = self.bubbles.lock() {
            if !inbox.iter().any(|item| item.id == bubble.id) {
                inbox.push(bubble.clone());
                if inbox.len() > 80 {
                    let overflow = inbox.len() - 80;
                    inbox.drain(0..overflow);
                }
            }
        }
        self.emit_event("pet:bubble", bubble);
    }

    pub fn pending_bubbles(&self) -> Vec<PetBubble> {
        self.bubbles
            .lock()
            .map(|items| items.clone())
            .unwrap_or_default()
    }

    pub fn ack_bubble(&self, id: &str) {
        if let Ok(mut inbox) = self.bubbles.lock() {
            inbox.retain(|item| item.id != id);
        }
    }

    pub fn clear_bubbles(&self) {
        if let Ok(mut inbox) = self.bubbles.lock() {
            inbox.clear();
        }
    }

    pub fn pet_ready(&self) -> PetReady {
        let settings = self.settings.read().unwrap().clone();
        PetReady {
            base_mood: self.active_mood(),
            muted: settings.pet_muted,
            bubbles: self.pending_bubbles(),
        }
    }

    pub fn set_hit_regions(&self, regions: Vec<HitRegion>) {
        if let Ok(mut guard) = self.hit_regions.lock() {
            *guard = regions;
        }
    }

    pub fn show_strong_reminder(&self, payload: ReminderPayload) {
        if let Ok(mut pending) = self.pending_reminder.lock() {
            *pending = Some(payload.clone());
        }
        self.emit_event("reminder:show", payload.clone());
        let Some(app) = self.app.get() else { return };
        if let Some(window) = app.get_webview_window("reminder") {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
        let muted = self.settings.read().map(|value| value.pet_muted).unwrap_or(false);
        if !muted {
            let body = format!(
                "「{}」还没开始，已经到点 {} 分钟啦。现在开始还来得及。",
                payload.title, payload.delay_minutes
            );
            let _ = app
                .notification()
                .builder()
                .title("水豚噜噜 · 专注提醒")
                .body(body)
                .show();
        }
    }

    pub fn pending_reminder(&self) -> Option<ReminderPayload> {
        self.pending_reminder.lock().ok().and_then(|value| value.clone())
    }

    pub fn ack_reminder(&self, id: &str) {
        if let Ok(mut pending) = self.pending_reminder.lock() {
            if pending.as_ref().map(|item| item.id.as_str()) == Some(id) {
                *pending = None;
            }
        }
    }

    pub fn hide_reminder_window(&self) {
        if let Some(app) = self.app.get() {
            if let Some(window) = app.get_webview_window("reminder") {
                let _ = window.hide();
            }
        }
    }

    pub fn take_focus(&self) -> Option<FocusRequest> {
        self.pending_focus.lock().ok().and_then(|mut value| value.take())
    }

    /// 打开工作台窗口并定位到某个视图/任务。无参数时默认定位当前计时中的任务。
    pub fn open_board(&self, mut request: OpenBoardRequest) {
        if request.task_id.is_none() && request.view.is_none() && request.date.is_none() {
            if let Ok(conn) = self.db.lock() {
                if let Ok(Some(active)) = timer_ops::get_active(&conn) {
                    request.task_id = Some(active.card_id);
                }
            }
        }
        if let Some(view) = request.view.as_deref() {
            if !["board", "focus", "report", "import", "chat"].contains(&view) {
                request.view = None;
            }
        }
        if request.task_id.is_some() {
            request.view = Some("board".into());
        }
        let focus = FocusRequest {
            task_id: request.task_id,
            view: request.view.clone(),
            date: request.date.clone(),
        };
        if let Ok(mut pending) = self.pending_focus.lock() {
            *pending = Some(focus);
        }
        self.emit_event("board:focus", json!({}));
        if let Some(app) = self.app.get() {
            if let Some(window) = app.get_webview_window("board") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }
    }

    pub fn checkpoint_timer(&self) {
        if let Ok(mut conn) = self.db.lock() {
            let _ = timer_ops::checkpoint(&mut conn);
        }
    }
}
