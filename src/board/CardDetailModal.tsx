import { useEffect, useState } from "react";
import {
  AlarmClock,
  CalendarDays,
  Check,
  Clock3,
  Trash2,
} from "lucide-react";
import { Modal, ConfirmDialog } from "@/components/Modal";
import { api } from "@/lib/api";
import type { KanbanCard, Priority, ScheduleInstance, TimerActive } from "@/lib/types";
import { formatClock, formatDateTime, formatDuration } from "@/lib/time";
import { cn } from "@/lib/utils";
import { toast } from "@/store/boardStore";
import { STATUS_LABEL } from "./helpers";

const PRIORITIES: { value: Priority; label: string; tone: string }[] = [
  { value: "low", label: "低", tone: "text-muted" },
  { value: "normal", label: "普通", tone: "text-ink" },
  { value: "high", label: "高", tone: "text-[#b34e3d]" },
];

const INSTANCE_STATE: Record<string, { label: string; dot: string }> = {
  pending: { label: "待开始", dot: "bg-[#c8b7a4]" },
  running: { label: "进行中", dot: "bg-brand" },
  paused: { label: "已暂停", dot: "bg-[#d5a13e]" },
  done: { label: "已完成", dot: "bg-leaf" },
  missed: { label: "已错过", dot: "bg-[#cf6050]" },
};

export function CardDetailModal({
  card,
  activeTimer,
  onClose,
  onChanged,
}: {
  card: KanbanCard | null;
  activeTimer: TimerActive | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [title, setTitle] = useState("");
  const [minutes, setMinutes] = useState(30);
  const [priority, setPriority] = useState<Priority>("normal");
  const [assignee, setAssignee] = useState("我");
  const [subtaskDone, setSubtaskDone] = useState(0);
  const [subtaskTotal, setSubtaskTotal] = useState(0);
  const [notes, setNotes] = useState("");
  const [instances, setInstances] = useState<ScheduleInstance[]>([]);
  const [instancesLoading, setInstancesLoading] = useState(false);
  const [manualMinutes, setManualMinutes] = useState(25);
  const [manualNote, setManualNote] = useState("");
  const [manualBusy, setManualBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!card) return;
    setTitle(card.title);
    setMinutes(Math.max(1, Math.round(card.plannedSeconds / 60)));
    setPriority(card.priority);
    setAssignee(card.assignee);
    setSubtaskDone(card.subtaskDone);
    setSubtaskTotal(card.subtaskTotal);
    setNotes(card.notes);
    setError(null);
    setBusy(false);
    setConfirmDelete(false);
    setInstances([]);
    setManualMinutes(25);
    setManualNote("");
    setManualBusy(false);
    setInstancesLoading(true);
    let disposed = false;
    api
      .cardInstances(card.id)
      .then((list) => {
        if (!disposed) setInstances(list);
      })
      .catch(() => {
        if (!disposed) setInstances([]);
      })
      .finally(() => {
        if (!disposed) setInstancesLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [card?.id]);

  if (!card) return null;

  const isActive = activeTimer?.cardId === card.id;

  const save = async () => {
    if (busy) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setError("任务标题不能为空");
      return;
    }
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
      setError("计划时长需要在 1 到 1440 分钟之间");
      return;
    }
    if (subtaskDone > subtaskTotal) {
      setError("已完成的子任务数不能大于总数");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.boardUpdate({
        id: card.id,
        title: trimmed,
        plannedSeconds: Math.round(minutes * 60),
        priority,
        assignee: assignee.trim() || "我",
        subtaskDone,
        subtaskTotal,
        notes: notes.trim(),
      });
      toast("任务已保存", "success");
      onChanged();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : "保存失败";
      setError(message);
      toast(message, "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.boardDelete(card.id);
      setConfirmDelete(false);
      toast("任务已删除", "success");
      onChanged();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : "删除失败";
      setError(message);
      toast(message, "error");
    } finally {
      setBusy(false);
    }
  };

  const addManualTime = async () => {
    if (manualBusy) return;
    if (!Number.isFinite(manualMinutes) || manualMinutes < 1 || manualMinutes > 1440) {
      setError("补录时长需要在 1 到 1440 分钟之间");
      return;
    }
    setManualBusy(true);
    setError(null);
    try {
      await api.timerAddManual(card.id, Math.round(manualMinutes), manualNote.trim());
      toast(`已补录 ${Math.round(manualMinutes)} 分钟到今日`, "success");
      setManualNote("");
      const list = await api.cardInstances(card.id).catch(() => instances);
      setInstances(list);
      onChanged();
    } catch (err) {
      const message = err instanceof Error ? err.message : "补录失败";
      setError(message);
      toast(message, "error");
    } finally {
      setManualBusy(false);
    }
  };

  return (
    <>
      <Modal
        open={card !== null}
        onClose={() => {
          if (!busy) onClose();
        }}
        title="任务详情"
        subtitle={
          <span className="inline-flex items-center gap-1.5">
            <span className="font-numeric font-extrabold tracking-wide text-ink/70">{card.code}</span>
            <span className="h-1 w-1 rounded-full bg-faint" />
            <span>{STATUS_LABEL[card.status]}</span>
            {isActive && (
              <>
                <span className="h-1 w-1 rounded-full bg-faint" />
                <span className="inline-flex items-center gap-1 font-bold text-brand-dark">
                  <Clock3 size={11} />
                  {formatClock(activeTimer?.effectiveSeconds ?? 0)}
                </span>
              </>
            )}
          </span>
        }
        width="max-w-[560px]"
        closeOnBackdrop={!busy}
        footer={
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-bold text-[#b34e3d] transition-colors hover:bg-[#f9e7e3] disabled:opacity-50"
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
            >
              <Trash2 size={13} />
              删除任务
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="h-9 rounded-full border border-line px-4 text-[12px] font-bold text-muted transition-colors hover:bg-cream hover:text-ink disabled:opacity-50"
                onClick={onClose}
                disabled={busy}
              >
                取消
              </button>
              <button
                type="button"
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-5 text-[12px] font-extrabold text-paper transition-all hover:bg-brand-dark active:scale-[0.98] disabled:opacity-60"
                onClick={() => void save()}
                disabled={busy}
              >
                <Check size={13} strokeWidth={2.8} />
                {busy ? "正在保存…" : "保存修改"}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="detail-title" className="mb-1.5 block text-[11px] font-extrabold tracking-wide text-muted">
              任务标题
            </label>
            <input
              id="detail-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={200}
              className="h-10 w-full rounded-xl border border-line bg-white/70 px-3 text-[13px] font-bold text-ink outline-none transition-colors focus:border-brand/50 focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="detail-minutes" className="mb-1.5 block text-[11px] font-extrabold tracking-wide text-muted">
                计划时长
              </label>
              <div className="flex h-10 items-center gap-1 rounded-xl border border-line bg-white/70 px-3 focus-within:border-brand/50">
                <input
                  id="detail-minutes"
                  type="number"
                  min={1}
                  max={1440}
                  value={minutes}
                  onChange={(event) => setMinutes(Math.max(1, Math.min(1440, Number(event.target.value) || 1)))}
                  className="w-full bg-transparent text-[12.5px] font-extrabold text-ink outline-none"
                />
                <span className="text-[10.5px] font-bold text-faint">分钟</span>
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[11px] font-extrabold tracking-wide text-muted">优先级</div>
              <div className="grid h-10 grid-cols-3 gap-1 rounded-xl bg-[#f4ede3] p-1">
                {PRIORITIES.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={cn(
                      "rounded-lg text-[11px] font-extrabold transition-all",
                      priority === item.value
                        ? cn("bg-paper shadow-[0_2px_6px_rgba(86,56,28,0.09)]", item.tone)
                        : "text-muted hover:text-ink",
                    )}
                    onClick={() => setPriority(item.value)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-3">
            <div>
              <label htmlFor="detail-assignee" className="mb-1.5 block text-[11px] font-extrabold tracking-wide text-muted">
                负责人
              </label>
              <input
                id="detail-assignee"
                value={assignee}
                onChange={(event) => setAssignee(event.target.value)}
                maxLength={24}
                className="h-10 w-full rounded-xl border border-line bg-white/70 px-3 text-[12.5px] font-bold text-ink outline-none focus:border-brand/50 focus:bg-white"
              />
            </div>
            <div>
              <div className="mb-1.5 text-[11px] font-extrabold tracking-wide text-muted">子任务进度</div>
              <div className="flex h-10 items-center gap-1 rounded-xl border border-line bg-white/70 px-2">
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={subtaskDone}
                  onChange={(event) => setSubtaskDone(Math.max(0, Math.min(999, Number(event.target.value) || 0)))}
                  className="w-10 bg-transparent text-center text-[12px] font-extrabold text-ink outline-none"
                  aria-label="已完成子任务"
                />
                <span className="text-[11px] font-bold text-faint">/</span>
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={subtaskTotal}
                  onChange={(event) => {
                    const nextTotal = Math.max(0, Math.min(999, Number(event.target.value) || 0));
                    setSubtaskTotal(nextTotal);
                    if (subtaskDone > nextTotal) setSubtaskDone(nextTotal);
                  }}
                  className="w-10 bg-transparent text-center text-[12px] font-extrabold text-ink outline-none"
                  aria-label="子任务总数"
                />
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="detail-notes" className="mb-1.5 block text-[11px] font-extrabold tracking-wide text-muted">
              备注
            </label>
            <textarea
              id="detail-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={2}
              maxLength={4000}
              placeholder="补充说明或完成标准"
              className="w-full resize-none rounded-xl border border-line bg-white/70 px-3 py-2 text-[12px] font-medium leading-relaxed text-ink outline-none placeholder:text-faint focus:border-brand/50 focus:bg-white"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-muted">
                <CalendarDays size={12} />
                日程与提醒
              </span>
              <span className="text-[10px] font-semibold text-faint">重复日程会展开未来 14 天</span>
            </div>
            <div className="rounded-2xl border border-line bg-[#fbf7f1] p-1.5">
              {instancesLoading ? (
                <div className="shimmer h-9 rounded-xl" />
              ) : instances.length === 0 ? (
                <div className="flex items-center justify-center gap-2 px-2 py-3 text-[10.5px] font-semibold text-faint">
                  <AlarmClock size={12} />
                  还没有日程提醒
                </div>
              ) : (
                <div className="scroll-thin max-h-[128px] space-y-1 overflow-y-auto">
                  {instances.map((instance) => {
                    const meta = INSTANCE_STATE[instance.state] ?? INSTANCE_STATE.pending;
                    return (
                      <div
                        key={instance.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-paper/70 px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", meta.dot)} />
                          <span className="truncate text-[10.5px] font-bold text-ink">
                            {formatDateTime(instance.startAt)}
                          </span>
                          <span className="shrink-0 text-[10px] font-semibold text-faint">
                            {formatDuration(instance.plannedSeconds)}
                          </span>
                        </div>
                        <span className="shrink-0 text-[10px] font-bold text-muted">{meta.label}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-[#fbf7f1] p-3">
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="text-[11px] font-extrabold tracking-wide text-muted">补录今日专注</span>
              <span className="text-[10px] font-semibold text-faint">线下已经完成的时长，只计入今天</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-[100px] shrink-0 items-center gap-1 rounded-xl border border-line bg-white/70 px-2.5 focus-within:border-brand/50">
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={manualMinutes}
                  onChange={(event) =>
                    setManualMinutes(Math.max(1, Math.min(1440, Number(event.target.value) || 1)))
                  }
                  className="w-full min-w-0 bg-transparent text-[12px] font-extrabold text-ink outline-none"
                  aria-label="补录分钟数"
                />
                <span className="shrink-0 whitespace-nowrap text-[10px] font-bold text-faint">分钟</span>
              </div>
              <input
                value={manualNote}
                onChange={(event) => setManualNote(event.target.value)}
                maxLength={200}
                placeholder="备注（可选）"
                className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-white/70 px-3 text-[11.5px] font-semibold text-ink outline-none placeholder:text-faint focus:border-brand/50"
                aria-label="补录备注"
              />
              <button
                type="button"
                onClick={() => void addManualTime()}
                disabled={manualBusy}
                className="h-9 shrink-0 rounded-full border border-brand/40 px-3.5 text-[11px] font-extrabold text-brand-dark transition-colors hover:bg-brand/10 disabled:opacity-50"
              >
                {manualBusy ? "补录中…" : "补录"}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-[#efc9c0] bg-[#fdf0ec] px-3 py-2 text-[11px] font-bold text-[#b34e3d]">
              {error}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title="删除这个任务？"
        description={
          <span>
            删除后「{card.title}」会从看板消失；历史日报中的快照不会改变。这个操作不能撤销。
          </span>
        }
        confirmLabel="删除任务"
        danger
        busy={busy}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
      />
    </>
  );
}
