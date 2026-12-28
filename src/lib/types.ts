export type CardStatus = "backlog" | "todo" | "doing" | "done";
export type Priority = "low" | "normal" | "high";
export type TimerRunState = "running" | "paused";
export type InstanceState = "pending" | "running" | "paused" | "done" | "missed";
export type BaseMood = "idle" | "focus" | "paused" | "sleep";
export type PetMood =
  | BaseMood
  | "remind"
  | "celebrate"
  | "petted"
  | "dragged";
export type BoardView = "board" | "focus" | "report" | "import" | "chat";
export type BubbleKind = "remind" | "done" | "overdue" | "report" | "info" | "quip";

export type PetQuipKind = "petted" | "remind" | "celebrate";

export interface LlmMessage {
  role: string;
  content: string;
}
export type BubbleActionType = "start" | "open-task" | "open-report" | "dismiss";

export interface ApiResponse<T> {
  ok: boolean;
  data: T | null;
  error: string | null;
  code?: string | null;
}

export interface KanbanCard {
  id: number;
  code: string;
  title: string;
  status: CardStatus;
  assignee: string;
  subtaskDone: number;
  subtaskTotal: number;
  sortOrder: number;
  plannedSeconds: number;
  effectiveSeconds: number;
  priority: Priority;
  notes: string;
  sourceDocId: number | null;
  sourceDocName: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface BoardData {
  backlog: KanbanCard[];
  todo: KanbanCard[];
  doing: KanbanCard[];
  done: KanbanCard[];
}

export interface BoardFilter {
  status?: CardStatus | null;
  timed?: "recorded" | "running" | null;
  sourceDocId?: number | null;
  todayOnly?: boolean;
}

export interface DocumentSummary {
  id: number;
  filename: string;
  mime: string;
  createdAt: string;
  draftCount: number;
}

export interface BoardCreateInput {
  title: string;
  status: CardStatus;
  plannedSeconds: number;
  plannedDate?: string | null;
  plannedStart?: string | null;
  assignee?: string | null;
  priority?: Priority | null;
  notes?: string | null;
}

export interface BoardUpdateInput {
  id: number;
  title?: string | null;
  plannedSeconds?: number | null;
  assignee?: string | null;
  subtaskDone?: number | null;
  subtaskTotal?: number | null;
  priority?: Priority | null;
  notes?: string | null;
}

export interface BoardMoveInput {
  id: number;
  toStatus: CardStatus;
  toIndex: number;
  startTimer?: boolean;
  switchRunning?: boolean;
}

export interface TimerConflict {
  cardId: number;
  cardTitle: string;
  cardCode: string;
  instanceId: number;
  state: TimerRunState;
}

export interface TimerActive {
  sessionId: number;
  instanceId: number;
  cardId: number;
  cardCode: string;
  cardTitle: string;
  state: TimerRunState;
  plannedSeconds: number;
  effectiveSeconds: number;
  startedAt: string;
  instanceDate: string;
}

export interface TimerToday {
  businessDate: string;
  plannedSeconds: number;
  effectiveSeconds: number;
  totalCount: number;
  completedCount: number;
  missedCount: number;
  partialCount: number;
  pendingCount: number;
}

export interface TimerState {
  active: TimerActive | null;
  today: TimerToday;
  serverNow: string;
}

export interface TimerStartResult {
  state: TimerState;
  conflict: TimerConflict | null;
}

export interface BoardMoveResult {
  card: KanbanCard | null;
  conflict: TimerConflict | null;
  started: boolean;
  timer: TimerState;
}

export interface BoardCompleteResult {
  card: KanbanCard | null;
  timer: TimerState;
}

export interface DraftTask {
  id: string;
  title: string;
  date: string;
  start: string;
  end: string;
  plannedMinutes: number;
  repeat: string | null;
  priority: Priority;
  confidence: "high" | "low";
  notes: string;
  sourceLine?: string | null;
}

export interface ImportResult {
  doc: DocumentSummary;
  tasks: DraftTask[];
  usedLlm: boolean;
  warnings: string[];
}

export interface ImportConfirmResult {
  cardIds: number[];
  instanceCount: number;
  skipped: number;
}

export interface ReportTotals {
  plannedSeconds: number;
  effectiveSeconds: number;
  totalCount: number;
  completedCount: number;
  partialCount: number;
  missedCount: number;
  pendingCount: number;
  autonomyRate: number;
  completionRate: number;
}

export interface ReportTask {
  instanceId: number;
  cardId: number | null;
  code: string;
  title: string;
  state: InstanceState;
  plannedSeconds: number;
  effectiveSeconds: number;
  startAt: string | null;
  endAt: string | null;
}

export interface ReportPayload {
  date: string;
  generatedAt: string;
  totals: ReportTotals;
  tasks: ReportTask[];
}

export interface ReportListItem {
  date: string;
  generatedAt: string;
  totals: ReportTotals;
}

export interface Settings {
  llmBaseUrl: string;
  llmModel: string;
  llmApiKey: string;
  llmPetQuips: boolean;
  preRemindMinutes: number;
  endRemindMinutes: number;
  strongDelayMinutes: number;
  idleThresholdSeconds: number;
  cardPrefix: string;
  petMuted: boolean;
  reportTime: string;
}

export type SettingsPatch = Partial<Settings>;

export interface PetBubble {
  id: string;
  kind: BubbleKind;
  time: string | null;
  title: string;
  body: string;
  action: BubbleActionType | null;
  actionLabel: string | null;
  cardId: number | null;
  instanceId: number | null;
  createdAt: string;
}

export interface PetReady {
  baseMood: BaseMood;
  muted: boolean;
  bubbles: PetBubble[];
}

export interface HitRegion {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OpenBoardRequest {
  taskId?: number | null;
  view?: BoardView | null;
  date?: string | null;
}

export interface FocusRequest {
  taskId: number | null;
  view: BoardView | null;
  date: string | null;
}

export interface BubbleActionInput {
  bubbleId: string;
  actionType: BubbleActionType;
  cardId?: number | null;
  instanceId?: number | null;
}

export interface BubbleActionResult {
  state: TimerState | null;
  message: string | null;
}

export interface ReminderPayload {
  id: string;
  instanceId: number;
  cardId: number;
  title: string;
  code: string;
  startAt: string;
  plannedSeconds: number;
  scheduledTime: string;
  delayMinutes: number;
}

export interface ScheduleInstance {
  id: number;
  cardId: number;
  instanceDate: string;
  startAt: string;
  endAt: string;
  state: InstanceState;
  plannedSeconds: number;
  effectiveSeconds: number;
  remindFlags: number;
}

export interface AppInfo {
  version: string;
  dbPath: string;
  dataDir: string;
}

export interface SeedDemoResult {
  seeded: boolean;
  message: string;
  cards: number;
  reports: number;
}
