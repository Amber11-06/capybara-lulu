import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CircleCheck, FileText, UserRound } from "lucide-react";
import type { KanbanCard, TimerActive } from "@/lib/types";
import { relativeTime } from "@/lib/time";
import { avatarTone, cn, initialOf } from "@/lib/utils";

export function CardContent({
  card,
  activeTimer,
  compact = false,
  highlight = false,
}: {
  card: KanbanCard;
  activeTimer: TimerActive | null;
  compact?: boolean;
  highlight?: boolean;
}) {
  const isActive = activeTimer?.cardId === card.id;
  const isDone = card.status === "done";
  const completedTime = card.completedAt ?? card.updatedAt;

  return (
    <div
      className={cn(
        "group/card relative rounded-[12px] border bg-paper shadow-[0_1px_2px_rgba(88,58,28,0.03)] transition-all duration-150",
        compact ? "px-2.5 py-2" : "px-3 py-2.5",
        isDone ? "border-line/80 opacity-80 hover:opacity-100" : "border-line hover:border-line-strong",
        "hover:shadow-[0_8px_20px_rgba(88,58,28,0.09)]",
        highlight && "ring-2 ring-brand ring-offset-2 ring-offset-[#f2e9dd]",
      )}
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="font-numeric text-[9.5px] font-extrabold tracking-[0.08em] text-faint">
            {card.code}
          </span>
          {card.priority === "high" && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#d25b4c]"
              title="高优先级"
            />
          )}
          {card.priority === "low" && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#c8b7a4]"
              title="低优先级"
            />
          )}
          {card.sourceDocName && (
            <span title={`导入自 ${card.sourceDocName}`} className="flex min-w-0 items-center">
              <FileText size={10} className="shrink-0 text-faint" />
            </span>
          )}
        </div>
        {isActive && activeTimer && (
          <span
            className={cn(
              "flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-extrabold leading-none",
              activeTimer.state === "running"
                ? "bg-brand-soft text-brand-dark"
                : "bg-[#f0e9de] text-muted",
            )}
          >
            <span
              className={cn(
                "h-1 w-1 rounded-full",
                activeTimer.state === "running" ? "bg-brand soft-pulse" : "bg-faint",
              )}
            />
            {activeTimer.state === "running" ? "专注中" : "已暂停"}
          </span>
        )}
      </div>

      <div
        className={cn(
          "mt-1.5 line-clamp-2 break-words font-bold leading-[1.45] text-ink",
          compact ? "text-[11.5px]" : "text-[12.5px]",
        )}
        title={card.title}
      >
        {card.title}
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <div
            className={cn(
              "flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-[9.5px] font-extrabold text-white shadow-inner",
              avatarTone(card.assignee),
            )}
          >
            {card.assignee === "我" ? <UserRound size={11} strokeWidth={2.5} /> : initialOf(card.assignee)}
          </div>
          <span className="assignee-name truncate text-[10px] font-bold text-muted">{card.assignee}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 text-[9.5px] font-semibold text-faint">
          {card.subtaskTotal > 0 && !compact && (
            <span className="flex items-center gap-0.5" title="子任务进度">
              <CircleCheck size={10} strokeWidth={2.2} />
              <span className="font-numeric">
                {card.subtaskDone}/{card.subtaskTotal}
              </span>
            </span>
          )}
          <span
            className="whitespace-nowrap"
            title={isDone ? `完成于 ${new Date(completedTime).toLocaleString()}` : `更新于 ${new Date(card.updatedAt).toLocaleString()}`}
          >
            {isDone ? "完成" : "更新"} {relativeTime(isDone ? completedTime : card.updatedAt)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function SortableCard({
  card,
  activeTimer,
  disabled,
  compact,
  highlight,
  onOpen,
}: {
  card: KanbanCard;
  activeTimer: TimerActive | null;
  disabled: boolean;
  compact?: boolean;
  highlight?: boolean;
  onOpen: (card: KanbanCard) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `card-${card.id}`,
    disabled,
    data: { type: "card", status: card.status },
  });

  return (
    <div
      ref={setNodeRef}
      id={`card-${card.id}`}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.28 : undefined,
      }}
      {...attributes}
      {...listeners}
      onClick={() => onOpen(card)}
      className={cn("touch-none select-none outline-none", !disabled && "cursor-grab active:cursor-grabbing")}
      data-card-id={card.id}
    >
      <CardContent card={card} activeTimer={activeTimer} compact={compact} highlight={highlight} />
    </div>
  );
}
