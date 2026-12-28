import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ApiResponse,
  AppInfo,
  BoardCompleteResult,
  BoardCreateInput,
  BoardData,
  BoardFilter,
  BoardMoveInput,
  BoardMoveResult,
  BoardUpdateInput,
  BoardView,
  BubbleActionInput,
  BubbleActionResult,
  CardStatus,
  DocumentSummary,
  DraftTask,
  FocusRequest,
  HitRegion,
  ImportConfirmResult,
  ImportResult,
  KanbanCard,
  LlmMessage,
  OpenBoardRequest,
  PetQuipKind,
  PetReady,
  ReminderPayload,
  ReportListItem,
  ReportPayload,
  ScheduleInstance,
  SeedDemoResult,
  Settings,
  SettingsPatch,
  TimerStartResult,
  TimerState,
} from "./types";

export class ApiError extends Error {
  code: string | null;
  constructor(message: string, code: string | null = null) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

export async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const response = await invoke<ApiResponse<T>>(command, args);
  if (!response || typeof response.ok !== "boolean") {
    throw new ApiError("主进程返回了无法识别的数据");
  }
  if (!response.ok) {
    throw new ApiError(response.error ?? "操作失败", response.code ?? null);
  }
  return response.data as T;
}

export function onEvent<T>(name: string, handler: (payload: T) => void): Promise<UnlistenFn> {
  return listen<T>(name, (event) => handler(event.payload));
}

export const EVENTS = {
  boardChanged: "board:changed",
  timerTick: "timer:tick",
  petMood: "pet:mood",
  petRemind: "pet:remind",
  petCelebrate: "pet:celebrate",
  petBubble: "pet:bubble",
  petMute: "pet:mute",
  reportGenerated: "report:generated",
  settingsChanged: "settings:changed",
  reminderShow: "reminder:show",
  boardFocus: "board:focus",
} as const;

export const api = {
  appInfo: () => call<AppInfo>("app_info"),

  settingsGet: () => call<Settings>("settings_get"),
  settingsUpdate: (patch: SettingsPatch) => call<Settings>("settings_update", { patch }),

  // ---------- board ----------
  boardList: (filter: BoardFilter | null = null) => call<BoardData>("board_list", { filter }),
  boardCreate: (input: BoardCreateInput) => call<KanbanCard>("board_create", { input }),
  boardUpdate: (input: BoardUpdateInput) => call<KanbanCard>("board_update", { input }),
  boardMove: (input: BoardMoveInput) => call<BoardMoveResult>("board_move", { input }),
  boardComplete: (cardId: number) => call<BoardCompleteResult>("board_complete", { cardId }),
  boardDelete: (cardId: number) => call<{ deleted: boolean }>("board_delete", { cardId }),
  boardClearDone: () => call<number>("board_clear_done"),
  boardSort: (status: CardStatus) => call<BoardData>("board_sort", { status }),
  cardInstances: (cardId: number) => call<ScheduleInstance[]>("card_instances", { cardId }),

  // ---------- documents / import ----------
  documentsList: () => call<DocumentSummary[]>("documents_list"),
  importDocument: (filePath: string) => call<ImportResult>("import_document", { filePath }),
  importConfirm: (docId: number | null, tasks: DraftTask[]) =>
    call<ImportConfirmResult>("import_confirm", { docId, tasks }),

  // ---------- timer ----------
  timerState: () => call<TimerState>("timer_state"),
  timerStartInstance: (instanceId: number, switchRunning = false) =>
    call<TimerStartResult>("timer_start_instance", { instanceId, switchRunning }),
  timerStartCard: (cardId: number, switchRunning = false) =>
    call<TimerStartResult>("timer_start_card", { cardId, switchRunning }),
  timerPause: () => call<TimerState>("timer_pause"),
  timerResume: () => call<TimerState>("timer_resume"),
  timerComplete: () => call<TimerState>("timer_complete"),
  timerAddManual: (cardId: number, minutes: number, note: string) =>
    call<TimerState>("timer_add_manual", { cardId, minutes, note }),

  // ---------- reports ----------
  reportList: (days = 7) => call<ReportListItem[]>("report_list", { days }),
  reportGet: (date: string) => call<ReportPayload | null>("report_get", { date }),

  // ---------- pet ----------
  petReady: () => call<PetReady>("pet_ready"),
  petUpdateHitRegions: (regions: HitRegion[]) =>
    call<boolean>("pet_update_hit_regions", { regions }),
  petSetDragging: (dragging: boolean) => call<boolean>("pet_set_dragging", { dragging }),
  petOpenBoard: (request: OpenBoardRequest = {}) => call<boolean>("pet_open_board", { request }),
  petContextMenu: () => call<boolean>("pet_context_menu"),
  petBubbleAck: (bubbleId: string) => call<boolean>("pet_bubble_ack", { bubbleId }),
  petBubbleAction: (input: BubbleActionInput) =>
    call<BubbleActionResult>("pet_bubble_action", {
      bubbleId: input.bubbleId,
      actionType: input.actionType,
      cardId: input.cardId ?? null,
      instanceId: input.instanceId ?? null,
    }),
  petChat: (messages: LlmMessage[]) => call<string>("pet_chat", { messages }),
  petQuip: (kind: PetQuipKind, title?: string | null) =>
    call<string>("pet_quip", { kind, title: title ?? null }),

  // ---------- reminder window ----------
  reminderReady: () => call<ReminderPayload | null>("reminder_ready"),
  reminderAck: (id: string) => call<boolean>("reminder_ack", { id }),
  reminderAction: (actionType: "start" | "dismiss", instanceId: number | null) =>
    call<{ timer: TimerState | null }>("reminder_action", { actionType, instanceId }),

  // ---------- window controls ----------
  windowHide: (label: string) => call<boolean>("window_hide", { label }),
  windowMinimize: (label: string) => call<boolean>("window_minimize", { label }),
  windowStartDrag: (label: string) => call<boolean>("window_start_drag", { label }),
  consumePendingFocus: () => call<FocusRequest | null>("consume_pending_focus"),
  openBoardDirect: (request: OpenBoardRequest) => call<boolean>("pet_open_board", { request }),
  openBoardView: (view: BoardView, date?: string | null) =>
    call<boolean>("pet_open_board", { request: { view, date: date ?? null } }),

  // ---------- demo data ----------
  seedDemo: () => call<SeedDemoResult>("seed_demo"),
  resetWorkspace: () => call<{ reset: boolean }>("reset_workspace"),
};
