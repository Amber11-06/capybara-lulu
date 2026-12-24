import { useEffect, useRef, useState } from "react";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ChevronRight, MoreHorizontal, Plus } from "lucide-react";
import type { CardStatus, KanbanCard, TimerActive } from "@/lib/types";
import { COLUMN_META } from "@/lib/board";
import { cn } from "@/lib/utils";
import { SortableCard } from "./BoardCard";

export function BoardColumn({
  status,
  cards,
  activeTimer,
  dragDisabled,
  compact,
  collapsed,
  highlightCardId,
  onToggleCollapse,
  onOpenCard,
  onAddCard,
  onClearDone,
  onSort,
}: {
  status: CardStatus;
  cards: KanbanCard[];
  activeTimer: TimerActive | null;
  dragDisabled: boolean;
  compact: boolean;
  collapsed: boolean;
  highlightCardId: number | null;
  onToggleCollapse: (status: CardStatus) => void;
  onOpenCard: (card: KanbanCard) => void;
  onAddCard: (status: CardStatus) => void;
  onClearDone: () => void;
  onSort: (status: CardStatus) => void;
}) {
  const meta = COLUMN_META[status];
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { setNodeRef, isOver } = useDroppable({
    id: `column-${status}`,
    disabled: dragDisabled || collapsed,
    data: { type: "column", status },
  });

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [menuOpen]);

  if (collapsed) {
    return (
      <section
        className={cn(
          "relative flex h-full w-11 flex-none flex-col rounded-[18px] p-1.5",
          meta.tint,
        )}
      >
        <button
          type="button"
          className="flex h-full w-full flex-col items-center gap-2 rounded-[14px] py-2 text-muted transition-colors hover:bg-white/40 hover:text-ink"
          onClick={() => onToggleCollapse(status)}
          title={`展开${meta.label}列`}
        >
          <ChevronRight size={14} />
          <span
            className="text-[11px] font-extrabold tracking-[0.15em]"
            style={{ writingMode: "vertical-rl" }}
          >
            {meta.label}
          </span>
          <span className="font-numeric text-[10px] font-extrabold text-faint">{cards.length}</span>
        </button>
      </section>
    );
  }

  return (
    <section
      className={cn(
        "relative flex h-full min-w-0 flex-1 flex-col rounded-[18px] p-1.5",
        meta.tint,
      )}
    >
      <div className="flex shrink-0 items-center gap-1.5 px-1.5 pb-1.5 pt-1">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", meta.dot)} />
        <span className="truncate text-[12px] font-extrabold tracking-[-0.01em] text-ink">
          {meta.label}
        </span>
        <span className="font-numeric rounded-full bg-white/55 px-1.5 py-0.5 text-[9.5px] font-extrabold leading-none text-muted">
          {cards.length}
        </span>
        <div className="ml-auto flex items-center gap-0.5">
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              aria-label={`${meta.label}列更多操作`}
              title="列操作"
              className="flex h-6 w-6 items-center justify-center rounded-full text-muted/80 transition-colors hover:bg-white/60 hover:text-ink"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <MoreHorizontal size={15} />
            </button>
            {menuOpen && (
              <div className="fade-slide-up absolute right-0 top-8 z-50 w-[158px] rounded-2xl border border-line bg-paper p-1.5 shadow-[0_14px_34px_rgba(76,48,22,0.18)]">
                {status === "done" && (
                  <button
                    type="button"
                    className="flex w-full items-center rounded-xl px-2.5 py-1.5 text-left text-[11.5px] font-bold text-muted transition-colors hover:bg-cream hover:text-ink disabled:opacity-40"
                    onClick={() => {
                      setMenuOpen(false);
                      onClearDone();
                    }}
                    disabled={cards.length === 0}
                  >
                    清空已完成
                  </button>
                )}
                <button
                  type="button"
                  className="flex w-full items-center rounded-xl px-2.5 py-1.5 text-left text-[11.5px] font-bold text-muted transition-colors hover:bg-cream hover:text-ink"
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleCollapse(status);
                  }}
                >
                  折叠列
                </button>
                <button
                  type="button"
                  className="flex w-full items-center rounded-xl px-2.5 py-1.5 text-left text-[11.5px] font-bold text-muted transition-colors hover:bg-cream hover:text-ink"
                  onClick={() => {
                    setMenuOpen(false);
                    onSort(status);
                  }}
                >
                  按更新时间排序
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            aria-label={`在${meta.label}新建任务`}
            title={`在「${meta.label}」新建任务`}
            className="flex h-6 w-6 items-center justify-center rounded-full text-muted/80 transition-colors hover:bg-white/60 hover:text-ink"
            onClick={() => onAddCard(status)}
          >
            <Plus size={15} />
          </button>
        </div>
      </div>

      <div
        ref={setNodeRef}
        className={cn(
          "relative flex min-h-0 flex-1 flex-col rounded-[13px] transition-colors",
          isOver && "bg-white/25 ring-1 ring-brand/25 ring-inset",
        )}
      >
        {cards.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-1.5 rounded-[13px] border border-dashed border-line/70 px-2 py-6">
            <img
              src="/lulu-face.png"
              alt=""
              draggable={false}
              className="h-10 w-10 rounded-full object-cover opacity-25 saturate-50"
            />
            <span className="text-[10.5px] font-semibold text-[#b3a18d]">无任务</span>
          </div>
        ) : (
          <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden px-0.5 pb-1 pt-0.5">
            <SortableContext
              items={cards.map((card) => `card-${card.id}`)}
              strategy={verticalListSortingStrategy}
            >
              {cards.map((card) => (
                <SortableCard
                  key={card.id}
                  card={card}
                  activeTimer={activeTimer}
                  disabled={dragDisabled}
                  compact={compact}
                  highlight={highlightCardId === card.id}
                  onOpen={onOpenCard}
                />
              ))}
            </SortableContext>
            <div className="h-0.5 shrink-0" />
          </div>
        )}
      </div>
    </section>
  );
}
