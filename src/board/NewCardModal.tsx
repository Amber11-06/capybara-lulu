import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CalendarClock, Sparkles } from "lucide-react";
import { Modal } from "@/components/Modal";
import { api } from "@/lib/api";
import type { CardStatus } from "@/lib/types";
import { addMinutesToTime, localDateString, pad2 } from "@/lib/time";
import { cn } from "@/lib/utils";
import { toast } from "@/store/boardStore";
import { STATUS_LABEL } from "./helpers";

const DURATION_PRESETS = [15, 25, 40, 60, 90];
const STATUSES: CardStatus[] = ["backlog", "todo", "doing", "done"];

function defaultSchedule(): { date: string; time: string } {
  const next = new Date(Date.now() + 30 * 60_000);
  return {
    date: localDateString(next),
    time: `${pad2(next.getHours())}:${pad2(next.getMinutes())}`,
  };
}

export function NewCardModal({
  open,
  initialStatus,
  onClose,
  onCreated,
}: {
  open: boolean;
  initialStatus: CardStatus;
  onClose: () => void;
  onCreated: (card: { title: string; scheduled: boolean }) => void;
}) {
  const defaults = useMemo(defaultSchedule, [open]);
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<CardStatus>(initialStatus);
  const [minutes, setMinutes] = useState(25);
  const [notes, setNotes] = useState("");
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [date, setDate] = useState(defaults.date);
  const [time, setTime] = useState(defaults.time);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const schedule = defaultSchedule();
    setTitle("");
    setStatus(initialStatus);
    setMinutes(initialStatus === "backlog" ? 30 : 25);
    setNotes("");
    setScheduleEnabled(false);
    setDate(schedule.date);
    setTime(schedule.time);
    setBusy(false);
    setError(null);
  }, [open, initialStatus]);

  const close = () => {
    if (busy) return;
    onClose();
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (busy) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setError("先给任务起个名字吧");
      return;
    }
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
      setError("计划时长需要在 1 到 1440 分钟之间");
      return;
    }
    if (scheduleEnabled && status !== "done" && (!date || !time)) {
      setError("请选择提醒日期和开始时间");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const card = await api.boardCreate({
        title: trimmed,
        status,
        plannedSeconds: Math.round(minutes * 60),
        plannedDate: scheduleEnabled && status !== "done" ? date : null,
        plannedStart: scheduleEnabled && status !== "done" ? time : null,
        notes: notes.trim() || null,
      });
      onCreated({
        title: card.title,
        scheduled: scheduleEnabled && status !== "done",
      });
      setBusy(false);
      onClose();
    } catch (err) {
      setBusy(false);
      const message = err instanceof Error ? err.message : "创建任务失败";
      setError(message);
      toast(message, "error");
    }
  };

  const endTime = addMinutesToTime(time, minutes);

  return (
    <Modal
      open={open}
      onClose={close}
      title="新建任务"
      subtitle="写下来，噜噜会帮你记住。"
      width="max-w-[480px]"
      closeOnBackdrop={!busy}
      footer={
        <div className="flex items-center justify-between gap-3">
          <div className="text-[10.5px] text-faint">
            {status === "doing" ? "保存后会立即开始专注计时" : "回车也可以保存"}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="h-9 rounded-full border border-line px-4 text-[12px] font-bold text-muted transition-colors hover:bg-cream hover:text-ink disabled:opacity-50"
              onClick={close}
              disabled={busy}
            >
              取消
            </button>
            <button
              type="submit"
              form="new-card-form"
              className="h-9 rounded-full bg-ink px-5 text-[12px] font-extrabold text-paper transition-all hover:bg-brand-dark active:scale-[0.98] disabled:opacity-60"
              disabled={busy}
            >
              {busy ? "正在创建…" : "创建任务"}
            </button>
          </div>
        </div>
      }
    >
      <form id="new-card-form" onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="new-card-title" className="mb-1.5 block text-[11px] font-extrabold tracking-wide text-muted">
            任务标题
          </label>
          <input
            id="new-card-title"
            autoFocus
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="例如：背单词 List 12"
            maxLength={200}
            className="h-10 w-full rounded-xl border border-line bg-white/70 px-3 text-[13px] font-bold text-ink outline-none transition-colors placeholder:font-medium focus:border-brand/50 focus:bg-white"
          />
        </div>

        <div>
          <div className="mb-1.5 text-[11px] font-extrabold tracking-wide text-muted">放到哪一列</div>
          <div className="grid grid-cols-4 gap-1.5 rounded-2xl bg-[#f4ede3] p-1">
            {STATUSES.map((value) => (
              <button
                key={value}
                type="button"
                className={cn(
                  "h-8 rounded-xl text-[11.5px] font-bold transition-all",
                  status === value
                    ? "bg-paper text-ink shadow-[0_2px_6px_rgba(86,56,28,0.1)]"
                    : "text-muted hover:text-ink",
                )}
                onClick={() => setStatus(value)}
              >
                {STATUS_LABEL[value]}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-extrabold tracking-wide text-muted">计划时长</span>
            <span className="font-numeric text-[10.5px] font-bold text-faint">
              {time} → {endTime}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {DURATION_PRESETS.map((value) => (
              <button
                key={value}
                type="button"
                className={cn(
                  "h-8 rounded-full border px-3 text-[11px] font-extrabold transition-all",
                  minutes === value
                    ? "border-brand/40 bg-brand-soft text-brand-dark"
                    : "border-line bg-paper text-muted hover:border-line-strong hover:text-ink",
                )}
                onClick={() => setMinutes(value)}
              >
                {value} 分钟
              </button>
            ))}
            <div className="flex h-8 items-center gap-1 rounded-full border border-line bg-paper px-2.5">
              <input
                type="number"
                min={1}
                max={1440}
                value={minutes}
                onChange={(event) => setMinutes(Math.max(1, Math.min(1440, Number(event.target.value) || 1)))}
                className="w-11 bg-transparent text-center text-[11px] font-extrabold text-ink outline-none"
                aria-label="自定义分钟数"
              />
              <span className="text-[10.5px] font-bold text-faint">分钟</span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-[#fbf7f1] p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-dark">
                <CalendarClock size={14} />
              </div>
              <div>
                <div className="text-[12px] font-extrabold text-ink">安排提醒</div>
                <div className="mt-0.5 text-[10.5px] leading-relaxed text-muted">
                  可选。届时噜噜会冒气泡提醒，到点仍未开始会触发强提醒。
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={scheduleEnabled}
              disabled={status === "done"}
              className={cn(
                "relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40",
                scheduleEnabled && status !== "done" ? "bg-brand" : "bg-[#d9cbbb]",
              )}
              onClick={() => setScheduleEnabled((value) => !value)}
            >
              <span
                className={cn(
                  "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all",
                  scheduleEnabled && status !== "done" ? "left-[22px]" : "left-0.5",
                )}
              />
            </button>
          </div>
          {scheduleEnabled && status !== "done" && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[10px] font-extrabold text-faint">日期</span>
                <input
                  type="date"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                  className="h-9 w-full rounded-xl border border-line bg-paper px-2.5 text-[11.5px] font-bold text-ink outline-none focus:border-brand/50"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] font-extrabold text-faint">开始时间</span>
                <input
                  type="time"
                  value={time}
                  onChange={(event) => setTime(event.target.value)}
                  className="h-9 w-full rounded-xl border border-line bg-paper px-2.5 text-[11.5px] font-bold text-ink outline-none focus:border-brand/50"
                />
              </label>
            </div>
          )}
        </div>

        <div>
          <label htmlFor="new-card-notes" className="mb-1.5 block text-[11px] font-extrabold tracking-wide text-muted">
            备注 <span className="font-medium text-faint">（可选）</span>
          </label>
          <textarea
            id="new-card-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
            maxLength={4000}
            placeholder="给自己留一句话，比如要完成到什么程度"
            className="w-full resize-none rounded-xl border border-line bg-white/70 px-3 py-2 text-[12px] font-medium leading-relaxed text-ink outline-none transition-colors placeholder:text-faint focus:border-brand/50 focus:bg-white"
          />
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-[#efc9c0] bg-[#fdf0ec] px-3 py-2 text-[11px] font-bold text-[#b34e3d]">
            <Sparkles size={13} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </form>
    </Modal>
  );
}
