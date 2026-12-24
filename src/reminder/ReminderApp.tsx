import { useCallback, useEffect, useState } from "react";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { AlarmClock, ArrowRight, Clock3, X } from "lucide-react";
import { api, EVENTS, onEvent } from "@/lib/api";
import type { ReminderPayload } from "@/lib/types";
import { formatDuration } from "@/lib/time";

export function ReminderApp() {
  const [reminder, setReminder] = useState<ReminderPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"start" | "dismiss" | null>(null);

  useEffect(() => {
    let disposed = false;
    let unlisten: UnlistenFn | null = null;
    const setup = async () => {
      unlisten = await onEvent<ReminderPayload>(EVENTS.reminderShow, (payload) => {
        if (disposed) return;
        setReminder(payload);
        setError(null);
        setBusy(null);
        void api.reminderAck(payload.id).catch(() => undefined);
      });
      try {
        const pending = await api.reminderReady();
        if (!disposed && pending) {
          setReminder((current) => current ?? pending);
          void api.reminderAck(pending.id).catch(() => undefined);
        }
      } catch (err) {
        console.error("reminder_ready failed", err);
      }
    };
    void setup();
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const dismiss = useCallback(async () => {
    if (busy) return;
    setBusy("dismiss");
    try {
      await api.reminderAction("dismiss", reminder?.instanceId ?? null);
      setReminder(null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "关闭提醒失败");
    } finally {
      setBusy(null);
    }
  }, [busy, reminder]);

  const start = useCallback(async () => {
    if (!reminder || busy) return;
    setBusy("start");
    setError(null);
    try {
      await api.reminderAction("start", reminder.instanceId);
      setReminder(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "开始专注失败");
    } finally {
      setBusy(null);
    }
  }, [busy, reminder]);

  if (!reminder) {
    return <div className="reminder-root" />;
  }

  return (
    <div className="reminder-root">
      <div
        className="reminder-card cursor-grab active:cursor-grabbing"
        onMouseDown={(event) => {
          if (event.button !== 0) return;
          if ((event.target as HTMLElement).closest("button")) return;
          void api.windowStartDrag("reminder").catch(() => undefined);
        }}
      >
        <div className="h-1.5 w-full bg-gradient-to-r from-brand via-sun to-rose" />
        <div className="flex h-full flex-col px-4 pb-3.5 pt-2.5">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#fbe1dc] text-[#d25b4c]">
              <AlarmClock size={15} strokeWidth={2.4} />
            </div>
            <div className="flex-1">
              <div className="text-[11px] font-extrabold tracking-[0.14em] text-[#c25744]">
                噜噜的强提醒
              </div>
              <div className="text-[10px] text-muted">到点还没开始，噜噜来叫你啦</div>
            </div>
            <button
              type="button"
              className="flex h-6 w-6 items-center justify-center rounded-full text-faint transition-colors hover:bg-cream-deep hover:text-ink"
              onClick={() => void dismiss()}
              aria-label="关闭"
            >
              <X size={14} strokeWidth={2.5} />
            </button>
          </div>

          <div className="mt-2 min-h-0 flex-1">
            <div className="line-clamp-2 text-[17px] font-extrabold leading-[1.35] text-ink">
              「{reminder.title}」还没开始
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1">
                <Clock3 size={12} />
                {reminder.scheduledTime} 开始
              </span>
              <span>已到点 {reminder.delayMinutes} 分钟</span>
              <span>计划 {formatDuration(reminder.plannedSeconds)}</span>
            </div>
          </div>

          {error && <div className="mb-1 text-[10.5px] text-[#c25744]">{error}</div>}
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full bg-ink text-[12px] font-extrabold text-paper transition-all hover:bg-brand-dark active:scale-[0.98] disabled:opacity-60"
              onClick={() => void start()}
              disabled={busy !== null}
            >
              {busy === "start" ? "正在开始…" : "开始专注"}
              {busy !== "start" && <ArrowRight size={13} />}
            </button>
            <button
              type="button"
              className="h-8 rounded-full border border-line px-4 text-[12px] font-bold text-muted transition-colors hover:bg-cream hover:text-ink disabled:opacity-60"
              onClick={() => void dismiss()}
              disabled={busy !== null}
            >
              先不了
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
