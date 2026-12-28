import { lazy, Suspense, useEffect, useState, type MouseEvent as ReactMouseEvent } from "react";
import {
  Columns3,
  FileUp,
  LineChart,
  MessageCircle,
  Minus,
  Pause,
  Play,
  Settings as SettingsIcon,
  Timer,
  X,
} from "lucide-react";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { api, EVENTS, onEvent } from "@/lib/api";
import { formatClock } from "@/lib/time";
import type { BoardView, Settings, TimerState } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useBoardStore, toast } from "@/store/boardStore";
import { Toasts } from "@/components/Toasts";
import { SettingsModal } from "./SettingsModal";
import { BoardPage } from "./BoardPage";
import { FocusPage } from "./FocusPage";
import { ImportPage } from "./ImportPage";
import { ChatPage } from "./ChatPage";

const ReportPage = lazy(() =>
  import("./ReportPage").then((module) => ({ default: module.ReportPage })),
);

const TABS: { view: BoardView; label: string; icon: typeof Columns3 }[] = [
  { view: "board", label: "看板", icon: Columns3 },
  { view: "focus", label: "专注", icon: Timer },
  { view: "report", label: "日报", icon: LineChart },
  { view: "import", label: "导入", icon: FileUp },
  { view: "chat", label: "聊天", icon: MessageCircle },
];

function TimerPill() {
  const timer = useBoardStore((state) => state.timer);
  const setTimer = useBoardStore((state) => state.setTimer);
  const setView = useBoardStore((state) => state.setView);
  const [busy, setBusy] = useState(false);
  const active = timer?.active ?? null;

  const toggle = async () => {
    if (!active || busy) return;
    setBusy(true);
    try {
      const next: TimerState =
        active.state === "running" ? await api.timerPause() : await api.timerResume();
      setTimer(next);
    } catch (error) {
      toast(error instanceof Error ? error.message : "计时操作失败", "error");
    } finally {
      setBusy(false);
    }
  };

  if (!active) {
    return (
      <button
        type="button"
        className="flex h-8 items-center gap-1.5 rounded-full border border-line bg-paper/70 px-3 text-[11px] font-bold text-muted transition-colors hover:border-line-strong hover:bg-paper hover:text-ink"
        onClick={() => setView("focus")}
        title="还没有开始计时，点击去专注"
      >
        <Timer size={13} />
        <span>未在专注</span>
      </button>
    );
  }

  const running = active.state === "running";
  return (
    <div
      className={cn(
        "flex h-8 items-center gap-1 rounded-full border pl-3 pr-1 transition-colors",
        running
          ? "border-[#f1cfae] bg-[#fdf0e3]"
          : "border-line bg-paper/80",
      )}
    >
      <button
        type="button"
        className="flex min-w-0 items-center gap-1.5 text-left"
        onClick={() => setView("focus")}
        title={`${active.cardTitle} · 点击查看专注页`}
      >
        <span
          className={cn(
            "h-1.5 w-1.5 shrink-0 rounded-full",
            running ? "bg-brand soft-pulse" : "bg-faint",
          )}
        />
        <span className="timer-card-title hide-narrow max-w-[90px] truncate text-[11px] font-bold text-ink">
          {active.cardTitle}
        </span>
        <span className={cn("font-numeric text-[11.5px] font-extrabold", running ? "text-brand-dark" : "text-muted")}>
          {formatClock(active.effectiveSeconds)}
        </span>
      </button>
      <button
        type="button"
        aria-label={running ? "暂停计时" : "继续计时"}
        className={cn(
          "flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-50",
          running ? "bg-brand text-white hover:bg-brand-dark" : "bg-ink text-paper hover:bg-brand-dark",
        )}
        onClick={() => void toggle()}
        disabled={busy}
      >
        {running ? <Pause size={11} fill="currentColor" /> : <Play size={11} fill="currentColor" />}
      </button>
    </div>
  );
}

export function BoardApp() {
  const view = useBoardStore((state) => state.view);
  const setView = useBoardStore((state) => state.setView);
  const settingsOpen = useBoardStore((state) => state.settingsOpen);
  const openSettings = useBoardStore((state) => state.openSettings);
  const closeSettings = useBoardStore((state) => state.closeSettings);

  useEffect(() => {
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];

    const setup = async () => {
      unlisteners.push(
        await onEvent<TimerState>(EVENTS.timerTick, (timer) => {
          if (disposed) return;
          useBoardStore.getState().setTimer(timer);
        }),
      );
      unlisteners.push(
        await onEvent<Settings>(EVENTS.settingsChanged, (settings) => {
          if (disposed) return;
          useBoardStore.getState().setSettings(settings);
        }),
      );
      unlisteners.push(
        await onEvent(EVENTS.reportGenerated, () => {
          if (disposed) return;
          useBoardStore.getState().bumpReportVersion();
        }),
      );
      unlisteners.push(
        await onEvent(EVENTS.boardFocus, () => {
          void api
            .consumePendingFocus()
            .then((focus) => {
              if (!disposed) useBoardStore.getState().applyFocus(focus);
            })
            .catch(() => undefined);
        }),
      );

      try {
        const [timer, settings, documents] = await Promise.all([
          api.timerState(),
          api.settingsGet(),
          api.documentsList(),
        ]);
        if (disposed) return;
        const store = useBoardStore.getState();
        store.setTimer(timer);
        store.setSettings(settings);
        store.setDocuments(documents);
        const focus = await api.consumePendingFocus();
        if (!disposed) store.applyFocus(focus);
      } catch (error) {
        if (!disposed) {
          toast(error instanceof Error ? error.message : "初始化工作台失败", "error");
        }
      }
    };

    void setup();
    return () => {
      disposed = true;
      unlisteners.forEach((unlisten) => {
        try {
          unlisten();
        } catch {
          // ignore
        }
      });
    };
  }, []);

  const handleHeaderMouseDown = (event: ReactMouseEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input, select, textarea, [role='button']")) return;
    void api.windowStartDrag("board").catch(() => undefined);
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-cream text-ink">
      <header
        className="relative z-30 flex h-[54px] shrink-0 items-center gap-2 border-b border-line/80 bg-[#fbf7f1]/95 px-4 backdrop-blur"
        onMouseDown={handleHeaderMouseDown}
      >
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-[#f8e6c2] ring-2 ring-white/80">
            <img src="/lulu-face.png" alt="" className="h-9 w-9 translate-y-[5px] object-cover" draggable={false} />
          </div>
          <div className="leading-none">
            <div className="text-[15px] font-extrabold tracking-[-0.01em] text-ink">水豚噜噜</div>
            <div className="hide-narrow mt-1 text-[8.5px] font-extrabold uppercase tracking-[0.24em] text-faint">
              Lulu&apos;s desk
            </div>
          </div>
        </div>

        <nav className="mx-auto flex min-w-0 items-center gap-1 rounded-full border border-line/80 bg-[#f3ebdf]/80 p-1">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = view === tab.view;
            return (
              <button
                key={tab.view}
                type="button"
                title={tab.label}
                className={cn(
                  "flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12px] font-extrabold transition-all",
                  active
                    ? "bg-paper text-ink shadow-[0_2px_8px_rgba(92,61,32,0.1)]"
                    : "text-muted hover:bg-paper/60 hover:text-ink",
                )}
                onClick={() => setView(tab.view)}
              >
                <Icon size={13} strokeWidth={active ? 2.5 : 2.1} />
                <span className="tab-label">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5">
          <TimerPill />
          <button
            type="button"
            aria-label="设置"
            title="设置"
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-paper hover:text-ink"
            onClick={openSettings}
          >
            <SettingsIcon size={16} strokeWidth={2.1} />
          </button>
          <div className="ml-0.5 flex items-center">
            <button
              type="button"
              aria-label="最小化"
              title="最小化"
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-paper hover:text-ink"
              onClick={() => void api.windowMinimize("board").catch(() => undefined)}
            >
              <Minus size={15} />
            </button>
            <button
              type="button"
              aria-label="隐藏工作台"
              title="隐藏（桌宠仍在桌面）"
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-[#f6ded8] hover:text-[#b44b3c]"
              onClick={() => void api.windowHide("board").catch(() => undefined)}
            >
              <X size={15} />
            </button>
          </div>
        </div>
      </header>

      <main className="relative min-h-0 flex-1 overflow-hidden">
        {view === "board" && <BoardPage />}
        {view === "focus" && <FocusPage />}
        {view === "report" && (
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-[11.5px] font-bold text-muted">
                正在展开日报图表…
              </div>
            }
          >
            <ReportPage />
          </Suspense>
        )}
        {view === "import" && <ImportPage />}
        {view === "chat" && <ChatPage />}
      </main>

      <SettingsModal open={settingsOpen} onClose={closeSettings} />
      <Toasts />
    </div>
  );
}
