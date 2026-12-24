import { create } from "zustand";
import { api } from "@/lib/api";
import type {
  BoardView,
  DocumentSummary,
  FocusRequest,
  Settings,
  TimerState,
} from "@/lib/types";

export type ToastKind = "success" | "error" | "info";

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

interface BoardStore {
  view: BoardView;
  focusCardId: number | null;
  focusNonce: number;
  reportDateRequest: string | null;
  reportRequestNonce: number;
  reportVersion: number;
  settings: Settings | null;
  timer: TimerState | null;
  documents: DocumentSummary[];
  toasts: Toast[];
  settingsOpen: boolean;
  setView: (view: BoardView) => void;
  applyFocus: (focus: FocusRequest | null) => void;
  setSettings: (settings: Settings) => void;
  setTimer: (timer: TimerState) => void;
  setDocuments: (documents: DocumentSummary[]) => void;
  refreshSettings: () => Promise<void>;
  refreshTimer: () => Promise<void>;
  refreshDocuments: () => Promise<void>;
  bumpReportVersion: () => void;
  openSettings: () => void;
  closeSettings: () => void;
  pushToast: (message: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;
}

let toastCounter = 0;

export const useBoardStore = create<BoardStore>((set, get) => ({
  view: "board",
  focusCardId: null,
  focusNonce: 0,
  reportDateRequest: null,
  reportRequestNonce: 0,
  reportVersion: 0,
  settings: null,
  timer: null,
  documents: [],
  toasts: [],
  settingsOpen: false,

  setView: (view) => set({ view }),
  applyFocus: (focus) => {
    if (!focus) return;
    const patch: Partial<BoardStore> = {};
    if (focus.view) patch.view = focus.view;
    if (focus.taskId != null) {
      patch.view = "board";
      patch.focusCardId = focus.taskId;
      patch.focusNonce = get().focusNonce + 1;
    }
    if (focus.date) {
      patch.reportDateRequest = focus.date;
      patch.reportRequestNonce = get().reportRequestNonce + 1;
    }
    set(patch);
  },
  setSettings: (settings) => set({ settings }),
  setTimer: (timer) => set({ timer }),
  setDocuments: (documents) => set({ documents }),
  bumpReportVersion: () => set((state) => ({ reportVersion: state.reportVersion + 1 })),
  openSettings: () => set({ settingsOpen: true }),
  closeSettings: () => set({ settingsOpen: false }),

  refreshSettings: async () => {
    try {
      const settings = await api.settingsGet();
      set({ settings });
    } catch (error) {
      get().pushToast(error instanceof Error ? error.message : "读取设置失败", "error");
    }
  },
  refreshTimer: async () => {
    try {
      const timer = await api.timerState();
      set({ timer });
    } catch (error) {
      get().pushToast(error instanceof Error ? error.message : "读取计时状态失败", "error");
    }
  },
  refreshDocuments: async () => {
    try {
      const documents = await api.documentsList();
      set({ documents });
    } catch (error) {
      get().pushToast(error instanceof Error ? error.message : "读取文档列表失败", "error");
    }
  },
  pushToast: (message, kind = "info") => {
    const id = ++toastCounter;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, kind, message }] }));
    window.setTimeout(() => get().dismissToast(id), kind === "error" ? 4800 : 3000);
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));

export function toast(message: string, kind: ToastKind = "info") {
  useBoardStore.getState().pushToast(message, kind);
}
