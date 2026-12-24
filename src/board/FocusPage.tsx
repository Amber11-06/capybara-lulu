import { useCallback, useEffect, useRef, useState } from "react";
import type { UnlistenFn } from "@tauri-apps/api/event";
import {
  Check,
  Clock3,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { ConfirmDialog } from "@/components/Modal";
import { api, EVENTS, onEvent } from "@/lib/api";
import { COLUMN_META } from "@/lib/board";
import type { KanbanCard, TimerConflict, TimerState } from "@/lib/types";
import {
  formatClock,
  formatDuration,
  formatTime,
  relativeTime,
} from "@/lib/time";
import { cn } from "@/lib/utils";
import { toast, useBoardStore } from "@/store/boardStore";
import { STATUS_LABEL } from "./helpers";

interface PendingStart {
  cardId: number;
  title: string;
  conflict: TimerConflict;
}

const RING_RADIUS = 82;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function Ring({
  effectiveSeconds,
  plannedSeconds,
  state,
}: {
  effectiveSeconds: number;
  plannedSeconds: number;
  state: "running" | "paused";
}) {
  const safePlanned = Math.max(1, plannedSeconds);
  const ratio = Math.min(1, Math.max(0, effectiveSeconds / safePlanned));
  const remaining = plannedSeconds - effectiveSeconds;
  const overtime = remaining < 0;
  const paused = state === "paused";
  const gradientId = paused ? "focus-ring-paused" : overtime ? "focus-ring-over" : "focus-ring-active";

  return (
    <div className="relative flex h-[206px] w-[206px] items-center justify-center">
      <div className="absolute inset-5 rounded-full border border-[#f1e2cf] bg-[radial-gradient(circle_at_50%_35%,#fffaf1_0%,#f9edda_58%,#f2e0c8_100%)] shadow-[inset_0_2px_14px_rgba(126,81,37,0.09),0_10px_30px_rgba(126,81,37,0.06)]" />
      <svg
        viewBox="0 0 190 190"
        className="absolute inset-0 h-full w-full"
        style={{ transform: "rotate(-90deg)" }}
      >
        <defs>
          <linearGradient id="focus-ring-active" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#f4c95b" />
            <stop offset="55%" stopColor="#e6853f" />
            <stop offset="100%" stopColor="#d96b3c" />
          </linearGradient>
          <linearGradient id="focus-ring-paused" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#d7c6b2" />
            <stop offset="100%" stopColor="#ab9782" />
          </linearGradient>
          <linearGradient id="focus-ring-over" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#e7a98a" />
            <stop offset="100%" stopColor="#cc5c4b" />
          </linearGradient>
        </defs>
        <circle cx="95" cy="95" r={RING_RADIUS} fill="none" stroke="#ead7c1" strokeWidth="12" />
        <circle
          cx="95"
          cy="95"
          r={RING_RADIUS}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={RING_CIRCUMFERENCE * (1 - ratio)}
          style={{ transition: "stroke-dashoffset 900ms linear, stroke 300ms ease" }}
        />
        <circle
          cx="177"
          cy="95"
          r="5.4"
          fill={paused ? "#ab9782" : overtime ? "#cc5c4b" : "#e6853f"}
          stroke="#fffaf1"
          strokeWidth="2.2"
        />
      </svg>
      <div className="relative z-10 flex flex-col items-center">
        <div className="flex items-center gap-1 text-[10.5px] font-extrabold tracking-[0.16em] text-muted">
          {overtime ? (
            <span className="text-[#b34e3d]">已超时</span>
          ) : paused ? (
            "已暂停"
          ) : (
            <>
              <span className={cn("h-1.5 w-1.5 rounded-full bg-brand", "soft-pulse")} />
              剩余
            </>
          )}
        </div>
        <div className="mt-1 font-numeric text-[36px] font-extrabold leading-none tracking-[-0.03em] text-ink">
          {formatClock(Math.abs(remaining))}
        </div>
        <div className="mt-2 text-[10px] font-semibold text-faint">
          有效 {formatClock(effectiveSeconds)} · 计划 {formatClock(plannedSeconds)}
        </div>
      </div>
    </div>
  );
}

function TodayMini({ today }: { today: TimerState["today"] | undefined }) {
  if (!today) return null;
  return (
    <div className="grid grid-cols-3 gap-2">
      <div className="rounded-2xl border border-line/80 bg-paper/70 px-2.5 py-2 text-center">
        <div className="font-numeric text-[15px] font-extrabold text-ink">
          {Math.round(today.plannedSeconds / 60)}
        </div>
        <div className="text-[9.5px] font-bold text-faint">计划分钟</div>
      </div>
      <div className="rounded-2xl border border-line/80 bg-paper/70 px-2.5 py-2 text-center">
        <div className="font-numeric text-[15px] font-extrabold text-ink">
          {Math.round(today.effectiveSeconds / 60)}
        </div>
        <div className="text-[9.5px] font-bold text-faint">有效分钟</div>
      </div>
      <div className="rounded-2xl border border-line/80 bg-paper/70 px-2.5 py-2 text-center">
        <div className="font-numeric text-[15px] font-extrabold text-ink">
          {today.completedCount}/{today.totalCount}
        </div>
        <div className="text-[9.5px] font-bold text-faint">已完成</div>
      </div>
    </div>
  );
}

export function FocusPage() {
  const timer = useBoardStore((state) => state.timer);
  const setTimer = useBoardStore((state) => state.setTimer);
  const setView = useBoardStore((state) => state.setView);
  const active = timer?.active ?? null;
  const [candidates, setCandidates] = useState<KanbanCard[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(true);
  const [busy, setBusy] = useState<"pause" | "resume" | "complete" | null>(null);
  const [startingCardId, setStartingCardId] = useState<number | null>(null);
  const [pendingStart, setPendingStart] = useState<PendingStart | null>(null);
  const [switchBusy, setSwitchBusy] = useState(false);
  const candidateLoadedAt = useRef(0);

  const loadCandidates = useCallback(async () => {
    try {
      const board = await api.boardList(null);
      const list = [...board.doing, ...board.todo, ...board.backlog].filter(
        (card) => card.status !== "done",
      );
      setCandidates(list);
      candidateLoadedAt.current = Date.now();
    } catch (error) {
      toast(error instanceof Error ? error.message : "读取候选任务失败", "error");
    } finally {
      setLoadingCandidates(false);
    }
  }, []);

  useEffect(() => {
    if (active) return;
    setLoadingCandidates(true);
    void loadCandidates();
  }, [active?.sessionId, loadCandidates]);

  useEffect(() => {
    let disposed = false;
    let unlisten: UnlistenFn | null = null;
    const setup = async () => {
      unlisten = await onEvent(EVENTS.boardChanged, () => {
        if (disposed) return;
        void loadCandidates();
      });
    };
    void setup();
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [loadCandidates]);

  const pauseOrResume = async () => {
    if (!active || busy) return;
    const action = active.state === "running" ? "pause" : "resume";
    setBusy(action);
    try {
      const next = action === "pause" ? await api.timerPause() : await api.timerResume();
      setTimer(next);
    } catch (error) {
      toast(error instanceof Error ? error.message : "计时操作失败", "error");
    } finally {
      setBusy(null);
    }
  };

  const complete = async () => {
    if (!active || busy) return;
    setBusy("complete");
    try {
      const next = await api.timerComplete();
      setTimer(next);
      toast("完成专注！噜噜为你鼓掌 🎉", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "结束专注失败", "error");
    } finally {
      setBusy(null);
    }
  };

  const startCandidate = async (card: KanbanCard) => {
    if (startingCardId != null) return;
    setStartingCardId(card.id);
    try {
      const result = await api.timerStartCard(card.id, false);
      setTimer(result.state);
      if (result.conflict) {
        setPendingStart({ cardId: card.id, title: card.title, conflict: result.conflict });
      } else {
        toast(`已开始专注 · ${card.title}`, "success");
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : "开始专注失败", "error");
    } finally {
      setStartingCardId(null);
    }
  };

  const confirmSwitch = async () => {
    if (!pendingStart || switchBusy) return;
    setSwitchBusy(true);
    try {
      const result = await api.timerStartCard(pendingStart.cardId, true);
      setTimer(result.state);
      setPendingStart(null);
      toast(`已切换到「${pendingStart.title}」`, "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "切换任务失败", "error");
    } finally {
      setSwitchBusy(false);
    }
  };

  const minutesDone = Math.round((active?.effectiveSeconds ?? 0) / 60);

  return (
    <div className="flex h-full min-h-0 flex-col px-5 pb-4 pt-4">
      <div className="flex shrink-0 items-end justify-between pb-3">
        <div>
          <div className="text-[19px] font-extrabold tracking-[-0.02em] text-ink">专注</div>
          <div className="mt-0.5 text-[10.5px] font-semibold text-muted">
            一次只做一件事，有效时长由噜噜在主进程里帮你累计。
          </div>
        </div>
        {active && (
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10.5px] font-extrabold",
              active.state === "running"
                ? "bg-brand-soft text-brand-dark"
                : "bg-[#efe8dd] text-muted",
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                active.state === "running" ? "bg-brand soft-pulse" : "bg-faint",
              )}
            />
            {active.state === "running" ? "正在专注" : "已暂停"}
          </span>
        )}
      </div>

      {active ? (
        <div className="grid min-h-0 flex-1 grid-cols-[1.08fr_0.92fr] gap-3">
          <div className="relative flex min-h-0 flex-col items-center justify-center overflow-hidden rounded-[24px] border border-line bg-paper shadow-[0_10px_30px_rgba(90,60,30,0.05)]">
            <div className="paper-noise pointer-events-none absolute inset-0 opacity-70" />
            <Ring
              effectiveSeconds={active.effectiveSeconds}
              plannedSeconds={active.plannedSeconds}
              state={active.state}
            />
            <div className="relative z-10 mt-2 flex items-center gap-2 text-[10px] font-semibold text-faint">
              <Clock3 size={11} />
              {formatTime(active.startedAt)} 开始 · 已专注 {minutesDone} 分钟
            </div>
          </div>

          <div className="flex min-h-0 flex-col gap-3">
            <div className="min-h-0 flex-1 rounded-[24px] border border-line bg-paper p-4">
              <div className="flex items-center gap-2">
                <span className="font-numeric text-[10px] font-extrabold tracking-[0.12em] text-faint">
                  {active.cardCode}
                </span>
                <span className="h-1 w-1 rounded-full bg-faint" />
                <span className="text-[10px] font-bold text-muted">进行中</span>
              </div>
              <div className="mt-1.5 line-clamp-2 text-[18px] font-extrabold leading-[1.4] tracking-[-0.01em] text-ink">
                {active.cardTitle}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-2xl bg-[#f8f2e9] px-3 py-2">
                  <div className="text-[9.5px] font-extrabold tracking-wide text-faint">计划</div>
                  <div className="mt-0.5 font-numeric text-[16px] font-extrabold text-ink">
                    {formatDuration(active.plannedSeconds)}
                  </div>
                </div>
                <div className="rounded-2xl bg-[#f8f2e9] px-3 py-2">
                  <div className="text-[9.5px] font-extrabold tracking-wide text-faint">已有效专注</div>
                  <div className="mt-0.5 font-numeric text-[16px] font-extrabold text-brand-dark">
                    {formatDuration(active.effectiveSeconds)}
                  </div>
                </div>
              </div>
              <div className="mt-3">
                <div className="flex items-center justify-between text-[9.5px] font-bold text-faint">
                  <span>计划进度</span>
                  <span className="font-numeric">
                    {active.plannedSeconds > 0
                      ? Math.round((active.effectiveSeconds / active.plannedSeconds) * 100)
                      : 0}
                    %
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#f0e7da]">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-700",
                      active.state === "running" ? "bg-brand" : "bg-[#bfae9b]",
                    )}
                    style={{
                      width: `${Math.min(100, Math.max(0, active.plannedSeconds > 0 ? (active.effectiveSeconds / active.plannedSeconds) * 100 : 0))}%`,
                    }}
                  />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-semibold text-muted">
                <span>有效 {minutesDone} 分钟</span>
                <span>·</span>
                <span>
                  {active.effectiveSeconds > active.plannedSeconds
                    ? `超出计划 ${formatDuration(active.effectiveSeconds - active.plannedSeconds)}`
                    : `还差 ${formatDuration(active.plannedSeconds - active.effectiveSeconds)}`}
                </span>
              </div>
            </div>

            <div className="rounded-[24px] border border-line bg-paper p-3.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="flex h-10 items-center justify-center gap-1.5 rounded-full border border-line bg-paper text-[12px] font-extrabold text-ink transition-colors hover:bg-cream disabled:opacity-50"
                  onClick={() => void pauseOrResume()}
                  disabled={busy !== null}
                >
                  {active.state === "running" ? <Pause size={13} /> : <Play size={13} />}
                  {busy === "pause" || busy === "resume"
                    ? "处理中…"
                    : active.state === "running"
                      ? "暂停一下"
                      : "继续专注"}
                </button>
                <button
                  type="button"
                  className="flex h-10 items-center justify-center gap-1.5 rounded-full bg-ink text-[12px] font-extrabold text-paper transition-all hover:bg-brand-dark active:scale-[0.98] disabled:opacity-50"
                  onClick={() => void complete()}
                  disabled={busy !== null}
                >
                  <Check size={14} strokeWidth={2.7} />
                  {busy === "complete" ? "正在完成…" : "完成专注"}
                </button>
              </div>
              {active.state === "paused" && (
                <div className="mt-2 text-center text-[9.5px] font-semibold text-faint">
                  暂停期间不累计有效时长；系统空闲超过设定阈值会自动暂停。
                </div>
              )}
            </div>

            <TodayMini today={timer?.today} />
          </div>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[0.95fr_1.05fr] gap-3">
          <div className="relative flex min-h-0 flex-col items-center justify-center overflow-hidden rounded-[24px] border border-line bg-paper px-5 py-4 text-center shadow-[0_10px_30px_rgba(90,60,30,0.04)]">
            <div className="paper-noise pointer-events-none absolute inset-0 opacity-80" />
            <img
              src="/lulu-face.png"
              alt="水豚噜噜"
              className="relative z-10 h-24 w-24 rounded-full bg-[#f8e6c2] object-cover shadow-[0_10px_24px_rgba(122,80,36,0.18)] ring-4 ring-[#fbf1df]"
              draggable={false}
            />
            <div className="relative z-10 mt-3 text-[18px] font-extrabold tracking-[-0.02em] text-ink">
              现在没有在专注
            </div>
            <div className="relative z-10 mt-1 max-w-[260px] text-[11px] leading-relaxed text-muted">
              选一件今天想完成的小事，开始后噜噜会在桌面上陪着你。
            </div>
            <div className="relative z-10 mt-4 w-full max-w-[280px]">
              <TodayMini today={timer?.today} />
            </div>
            <div className="relative z-10 mt-3 flex items-center gap-2">
              <button
                type="button"
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-[11px] font-extrabold text-muted transition-colors hover:bg-cream hover:text-ink"
                onClick={() => setView("board")}
              >
                <Sparkles size={12} />
                回到看板
              </button>
              <button
                type="button"
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-[11px] font-extrabold text-muted transition-colors hover:bg-cream hover:text-ink"
                onClick={() => setView("import")}
              >
                导入日程
              </button>
            </div>
          </div>

          <div className="flex min-h-0 flex-col rounded-[24px] border border-line bg-paper p-3.5">
            <div className="mb-2 flex shrink-0 items-center justify-between">
              <div>
                <div className="text-[13px] font-extrabold text-ink">从哪件小事开始？</div>
                <div className="mt-0.5 text-[10px] font-semibold text-faint">
                  选择后立即开始计时，并进入「进行中」
                </div>
              </div>
              <button
                type="button"
                className="flex h-7 w-7 items-center justify-center rounded-full text-faint transition-colors hover:bg-cream hover:text-ink"
                onClick={() => void loadCandidates()}
                title="刷新"
                aria-label="刷新候选任务"
              >
                <RefreshCw size={13} />
              </button>
            </div>
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto pr-0.5">
              {loadingCandidates ? (
                <div className="space-y-2">
                  {[0, 1, 2, 3].map((item) => (
                    <div key={item} className="shimmer h-[52px] rounded-2xl" />
                  ))}
                </div>
              ) : candidates.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-[#fbf7f1] p-4 text-center">
                  <img src="/lulu-face.png" alt="" className="h-10 w-10 rounded-full opacity-30" />
                  <div className="text-[11.5px] font-extrabold text-ink">看板上还没有任务</div>
                  <div className="max-w-[230px] text-[10.5px] leading-relaxed text-muted">
                    先新建一个任务，或者导入你的课表 / 计划表，就可以开始专注了。
                  </div>
                  <button
                    type="button"
                    className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[11px] font-extrabold text-paper transition-colors hover:bg-brand-dark"
                    onClick={() => setView("board")}
                  >
                    <Plus size={12} />
                    去新建任务
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {candidates.map((card) => {
                    const meta = COLUMN_META[card.status];
                    const disabled = startingCardId != null;
                    return (
                      <div
                        key={card.id}
                        className="flex items-center gap-2.5 rounded-2xl border border-line/80 bg-[#fbf8f3] px-3 py-2.5 transition-colors hover:border-line-strong hover:bg-paper"
                      >
                        <span className={cn("h-2 w-2 shrink-0 rounded-full", meta.dot)} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-numeric text-[9px] font-extrabold tracking-[0.08em] text-faint">
                              {card.code}
                            </span>
                            <span className="text-[9.5px] font-bold text-faint">
                              {STATUS_LABEL[card.status]} · {formatDuration(card.plannedSeconds)}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[12px] font-extrabold text-ink">
                            {card.title}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-ink px-2.5 text-[10.5px] font-extrabold text-paper transition-all hover:bg-brand-dark disabled:opacity-40"
                          onClick={() => void startCandidate(card)}
                          disabled={disabled}
                        >
                          {startingCardId === card.id ? (
                            "开始中…"
                          ) : (
                            <>
                              <Play size={10} fill="currentColor" />
                              开始
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="mt-2 shrink-0 text-center text-[9.5px] font-semibold text-faint">
              同一时间只允许一个任务处于进行中；切换时会先请你确认。
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingStart !== null}
        title="切换专注任务？"
        description={
          pendingStart ? (
            <span>
              「<strong className="text-ink">{pendingStart.conflict.cardTitle}</strong>」正在专注中。
              <br />
              暂停它，转而开始「<strong className="text-ink">{pendingStart.title}</strong>」？
            </span>
          ) : null
        }
        confirmLabel="暂停并切换"
        cancelLabel="先不切换"
        busy={switchBusy}
        onCancel={() => setPendingStart(null)}
        onConfirm={() => void confirmSwitch()}
      />
    </div>
  );
}
