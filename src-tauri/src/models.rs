use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiResponse<T> {
    pub ok: bool,
    pub data: Option<T>,
    pub error: Option<String>,
    pub code: Option<String>,
}

impl<T> ApiResponse<T> {
    pub fn ok(data: T) -> Self {
        Self {
            ok: true,
            data: Some(data),
            error: None,
            code: None,
        }
    }

    pub fn err(message: impl Into<String>, code: Option<&str>) -> Self {
        Self {
            ok: false,
            data: None,
            error: Some(message.into()),
            code: code.map(|value| value.to_string()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub llm_base_url: String,
    pub llm_model: String,
    pub llm_api_key: String,
    pub llm_pet_quips: bool,
    pub pre_remind_minutes: i64,
    pub end_remind_minutes: i64,
    pub strong_delay_minutes: i64,
    pub idle_threshold_seconds: i64,
    pub card_prefix: String,
    pub pet_muted: bool,
    pub report_time: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            llm_base_url: String::new(),
            llm_model: String::new(),
            llm_api_key: String::new(),
            llm_pet_quips: true,
            pre_remind_minutes: 5,
            end_remind_minutes: 2,
            strong_delay_minutes: 5,
            idle_threshold_seconds: 180,
            card_prefix: "ROOT".into(),
            pet_muted: false,
            report_time: "23:59:50".into(),
        }
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub llm_base_url: Option<String>,
    pub llm_model: Option<String>,
    pub llm_api_key: Option<String>,
    pub llm_pet_quips: Option<bool>,
    pub pre_remind_minutes: Option<i64>,
    pub end_remind_minutes: Option<i64>,
    pub strong_delay_minutes: Option<i64>,
    pub idle_threshold_seconds: Option<i64>,
    pub card_prefix: Option<String>,
    pub pet_muted: Option<bool>,
    pub report_time: Option<String>,
}

/// OpenAI 兼容 Chat Completions 接口里通用的消息结构。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KanbanCard {
    pub id: i64,
    pub code: String,
    pub title: String,
    pub status: String,
    pub assignee: String,
    pub subtask_done: i64,
    pub subtask_total: i64,
    pub sort_order: f64,
    pub planned_seconds: i64,
    pub effective_seconds: i64,
    pub priority: String,
    pub notes: String,
    pub source_doc_id: Option<i64>,
    pub source_doc_name: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub completed_at: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardData {
    pub backlog: Vec<KanbanCard>,
    pub todo: Vec<KanbanCard>,
    pub doing: Vec<KanbanCard>,
    pub done: Vec<KanbanCard>,
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardFilter {
    pub status: Option<String>,
    pub timed: Option<String>,
    pub source_doc_id: Option<i64>,
    pub today_only: Option<bool>,
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardCreateInput {
    pub title: String,
    pub status: String,
    pub planned_seconds: Option<i64>,
    pub planned_date: Option<String>,
    pub planned_start: Option<String>,
    pub assignee: Option<String>,
    pub priority: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardUpdateInput {
    pub id: i64,
    pub title: Option<String>,
    pub planned_seconds: Option<i64>,
    pub assignee: Option<String>,
    pub subtask_done: Option<i64>,
    pub subtask_total: Option<i64>,
    pub priority: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardMoveInput {
    pub id: i64,
    pub to_status: String,
    pub to_index: i64,
    #[serde(default)]
    pub start_timer: Option<bool>,
    #[serde(default)]
    pub switch_running: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerConflict {
    pub card_id: i64,
    pub card_title: String,
    pub card_code: String,
    pub instance_id: i64,
    pub state: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerActive {
    pub session_id: i64,
    pub instance_id: i64,
    pub card_id: i64,
    pub card_code: String,
    pub card_title: String,
    pub state: String,
    pub planned_seconds: i64,
    pub effective_seconds: i64,
    pub started_at: String,
    pub instance_date: String,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TimerToday {
    pub business_date: String,
    pub planned_seconds: i64,
    pub effective_seconds: i64,
    pub total_count: i64,
    pub completed_count: i64,
    pub missed_count: i64,
    pub partial_count: i64,
    pub pending_count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerState {
    pub active: Option<TimerActive>,
    pub today: TimerToday,
    pub server_now: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerStartResult {
    pub state: TimerState,
    pub conflict: Option<TimerConflict>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardMoveResult {
    pub card: Option<KanbanCard>,
    pub conflict: Option<TimerConflict>,
    pub started: bool,
    pub timer: TimerState,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardCompleteResult {
    pub card: Option<KanbanCard>,
    pub timer: TimerState,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DraftTask {
    #[serde(default)]
    pub id: String,
    #[serde(default = "default_title")]
    pub title: String,
    #[serde(default)]
    pub date: String,
    #[serde(default = "default_start")]
    pub start: String,
    #[serde(default)]
    pub end: String,
    #[serde(default)]
    pub planned_minutes: i64,
    #[serde(default)]
    pub repeat: Option<String>,
    #[serde(default = "default_priority")]
    pub priority: String,
    #[serde(default = "default_confidence")]
    pub confidence: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub source_line: Option<String>,
}

impl DraftTask {
    pub fn new(title: impl Into<String>, date: impl Into<String>, start: impl Into<String>) -> Self {
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            title: title.into(),
            date: date.into(),
            start: start.into(),
            end: String::new(),
            planned_minutes: 30,
            repeat: None,
            priority: "normal".into(),
            confidence: "low".into(),
            notes: String::new(),
            source_line: None,
        }
    }
}

fn default_title() -> String {
    "未命名任务".into()
}
fn default_start() -> String {
    "09:00".into()
}
fn default_priority() -> String {
    "normal".into()
}
fn default_confidence() -> String {
    "low".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentSummary {
    pub id: i64,
    pub filename: String,
    pub mime: String,
    pub created_at: String,
    pub draft_count: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub doc: DocumentSummary,
    pub tasks: Vec<DraftTask>,
    pub used_llm: bool,
    pub warnings: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportConfirmResult {
    pub card_ids: Vec<i64>,
    pub instance_count: i64,
    pub skipped: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ReportTotals {
    pub planned_seconds: i64,
    pub effective_seconds: i64,
    pub total_count: i64,
    pub completed_count: i64,
    pub partial_count: i64,
    pub missed_count: i64,
    pub pending_count: i64,
    pub autonomy_rate: f64,
    pub completion_rate: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportTask {
    pub instance_id: i64,
    pub card_id: Option<i64>,
    pub code: String,
    pub title: String,
    pub state: String,
    pub planned_seconds: i64,
    pub effective_seconds: i64,
    pub start_at: Option<String>,
    pub end_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportPayload {
    pub date: String,
    pub generated_at: String,
    pub totals: ReportTotals,
    pub tasks: Vec<ReportTask>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportListItem {
    pub date: String,
    pub generated_at: String,
    pub totals: ReportTotals,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetBubble {
    pub id: String,
    pub kind: String,
    pub time: Option<String>,
    pub title: String,
    pub body: String,
    pub action: Option<String>,
    pub action_label: Option<String>,
    pub card_id: Option<i64>,
    pub instance_id: Option<i64>,
    pub created_at: String,
}

impl PetBubble {
    pub fn info(title: impl Into<String>, body: impl Into<String>) -> Self {
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            kind: "info".into(),
            time: None,
            title: title.into(),
            body: body.into(),
            action: None,
            action_label: None,
            card_id: None,
            instance_id: None,
            created_at: crate::util::now_iso(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetReady {
    pub base_mood: String,
    pub muted: bool,
    pub bubbles: Vec<PetBubble>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HitRegion {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenBoardRequest {
    pub task_id: Option<i64>,
    pub view: Option<String>,
    pub date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FocusRequest {
    pub task_id: Option<i64>,
    pub view: Option<String>,
    pub date: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BubbleActionResult {
    pub state: Option<TimerState>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderPayload {
    pub id: String,
    pub instance_id: i64,
    pub card_id: i64,
    pub title: String,
    pub code: String,
    pub start_at: String,
    pub planned_seconds: i64,
    pub scheduled_time: String,
    pub delay_minutes: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleInstance {
    pub id: i64,
    pub card_id: i64,
    pub instance_date: String,
    pub start_at: String,
    pub end_at: String,
    pub state: String,
    pub planned_seconds: i64,
    pub effective_seconds: i64,
    pub remind_flags: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub db_path: String,
    pub data_dir: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeedDemoResult {
    pub seeded: bool,
    pub message: String,
    pub cards: i64,
    pub reports: i64,
}
