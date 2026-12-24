//! 主进程常驻循环：桌面光标命中检测、计时心跳 / 空闲检测、1 秒一次的时间广播。

use crate::platform;
use crate::state::AppState;
use crate::timer_ops;
use chrono::Utc;
use serde_json::json;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;
use tauri::Manager;

/// 约 20Hz 读取全局光标位置。因为桌宠窗口默认是点击穿透的，WebView 收不到
/// hover 事件，所以只能在主进程里比较全局光标与前端上报的命中区域。
pub fn spawn_cursor_watcher(state: Arc<AppState>) {
    tauri::async_runtime::spawn(async move {
        let mut inside = false;
        let mut last_local: Option<(f64, f64)> = None;
        loop {
            if state.shutting_down.load(Ordering::Relaxed) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(35)).await;
            let Some(app) = state.app_handle() else { continue };
            let Some(window) = app.get_webview_window("pet") else { continue };
            if let Ok(false) = window.is_visible() {
                continue;
            }
            if state.dragging.load(Ordering::Relaxed) {
                // 拖动中暂停命中检测，避免窗口跟随光标时被切回穿透。
                continue;
            }
            let regions = state.hit_regions.lock().map(|value| value.clone()).unwrap_or_default();
            let cursor = platform::cursor_position();
            let mut hit = false;
            let mut local = (0.0, 0.0);
            if let (Some((cursor_x, cursor_y)), Ok(position), Ok(scale)) =
                (cursor, window.outer_position(), window.scale_factor())
            {
                let x = (cursor_x - position.x as f64) / scale;
                let y = (cursor_y - position.y as f64) / scale;
                local = (x, y);
                hit = regions.iter().any(|region| {
                    x >= region.x
                        && y >= region.y
                        && x <= region.x + region.width
                        && y <= region.y + region.height
                });
            }
            if hit {
                if !inside {
                    let _ = window.set_ignore_cursor_events(false);
                    inside = true;
                    state.cursor_inside.store(true, Ordering::Relaxed);
                }
                let moved = last_local
                    .map(|(x, y)| (x - local.0).abs() > 0.25 || (y - local.1).abs() > 0.25)
                    .unwrap_or(true);
                if moved {
                    last_local = Some(local);
                    state.emit_event(
                        "pet:cursor",
                        json!({"inside": true, "x": local.0, "y": local.1}),
                    );
                }
            } else if inside {
                let _ = window.set_ignore_cursor_events(true);
                inside = false;
                last_local = None;
                state.cursor_inside.store(false, Ordering::Relaxed);
                state.emit_event("pet:cursor", json!({"inside": false, "x": 0.0, "y": 0.0}));
            }
        }
    });
}

pub fn spawn_timer_loop(state: Arc<AppState>) {
    tauri::async_runtime::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(1));
        let mut seconds_since_start = 0u64;
        loop {
            ticker.tick().await;
            if state.shutting_down.load(Ordering::Relaxed) {
                break;
            }
            seconds_since_start += 1;

            // 每 5 秒检查一次系统空闲；空闲超过阈值时自动暂停计时，并扣除超出部分。
            if seconds_since_start % 5 == 0 {
                let idle = platform::idle_seconds();
                let threshold = state
                    .settings
                    .read()
                    .map(|value| value.idle_threshold_seconds)
                    .unwrap_or(180);
                if idle > threshold {
                    let paused = {
                        let Ok(mut conn) = state.db.lock() else { continue };
                        match timer_ops::auto_pause_idle(&mut conn, Utc::now(), idle, threshold) {
                            Ok(outcome) => outcome,
                            Err(error) => {
                                eprintln!("[timer] idle pause failed: {error:#}");
                                None
                            }
                        }
                    };
                    if let Some(outcome) = paused {
                        state.emit_board_changed();
                        state.emit_mood();
                        let mut bubble = crate::models::PetBubble::info(
                            format!("「{}」已自动暂停", outcome.card_title),
                            format!(
                                "检测到 {} 没有操作，已暂停计时并扣除空闲时间。",
                                crate::util::format_duration_zh(outcome.idle_seconds)
                            ),
                        );
                        bubble.kind = "info".into();
                        state.emit_bubble(bubble);
                    }
                }
            }

            // 每 30 秒写一次心跳（汇总当前 running 区间的秒数）。
            if seconds_since_start % 30 == 0 {
                let Ok(mut conn) = state.db.lock() else { continue };
                let now = Utc::now();
                if let Err(error) = timer_ops::heartbeat(&mut conn, now) {
                    eprintln!("[timer] heartbeat failed: {error:#}");
                }
                drop(conn);
            }

            state.emit_timer();
        }
    });
}
