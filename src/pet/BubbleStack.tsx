import { useEffect, useRef, useState } from "react";
import {
  AlarmClock,
  BarChart3,
  Bell,
  CheckCircle2,
  Info,
  Sparkles,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { BubbleActionType, PetBubble } from "@/lib/types";

const BUBBLE_LIFETIME_MS = 8000;

function BubbleIcon({ kind }: { kind: PetBubble["kind"] }) {
  const common = { size: 14, strokeWidth: 2.3 };
  switch (kind) {
    case "done":
      return <CheckCircle2 {...common} className="text-leaf" />;
    case "overdue":
      return <AlarmClock {...common} className="text-[#d25b4c]" />;
    case "report":
      return <BarChart3 {...common} className="text-[#c08d2e]" />;
    case "info":
      return <Info {...common} className="text-lilac" />;
    case "quip":
      return <Sparkles {...common} className="text-brand" />;
    default:
      return <Bell {...common} className="text-brand" />;
  }
}

function iconTone(kind: PetBubble["kind"]): string {
  switch (kind) {
    case "done":
      return "bg-leaf-soft";
    case "overdue":
      return "bg-[#fbe1dc]";
    case "report":
      return "bg-sun-soft";
    case "info":
      return "bg-lilac-soft";
    case "quip":
      return "bg-brand-soft";
    default:
      return "bg-brand-soft";
  }
}

function BubbleCard({
  bubble,
  onDismiss,
  onAction,
  onCardClick,
}: {
  bubble: PetBubble;
  onDismiss: (id: string) => void;
  onAction: (bubble: PetBubble, actionType: BubbleActionType) => void;
  onCardClick: (bubble: PetBubble) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const remainingRef = useRef(BUBBLE_LIFETIME_MS);

  useEffect(() => {
    if (hovered) return;
    const startedAt = performance.now();
    const timer = window.setTimeout(() => {
      remainingRef.current = 0;
      onDismiss(bubble.id);
    }, Math.max(0, remainingRef.current));
    return () => {
      window.clearTimeout(timer);
      remainingRef.current = Math.max(0, remainingRef.current - (performance.now() - startedAt));
    };
  }, [bubble.id, hovered, onDismiss]);

  return (
    <div
      className={cn("pet-bubble", `bubble-${bubble.kind}`)}
      title={`${bubble.title} · ${bubble.body}`}
      onClick={() => onCardClick(bubble)}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      role="status"
    >
      <div
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
          iconTone(bubble.kind),
        )}
      >
        <BubbleIcon kind={bubble.kind} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5">
          {bubble.time && (
            <span className="shrink-0 font-numeric text-[11.5px] font-extrabold leading-[16px] text-brand-dark">
              {bubble.time}
            </span>
          )}
          <span className="truncate text-[12px] font-extrabold leading-[16px] text-ink">
            {bubble.title}
          </span>
        </div>
        <div
          className={cn(
            "text-[10.5px] leading-[15px] text-muted",
            bubble.kind === "quip" ? "bubble-quip-body" : "truncate",
          )}
        >
          {bubble.body}
        </div>
      </div>
      {bubble.action && bubble.actionLabel && (
        <button
          type="button"
          className="shrink-0 rounded-full bg-ink px-2.5 py-1 text-[10.5px] font-bold leading-none text-paper transition-colors hover:bg-brand-dark active:scale-95"
          onClick={(event) => {
            event.stopPropagation();
            onAction(bubble, bubble.action as BubbleActionType);
          }}
        >
          {bubble.actionLabel}
        </button>
      )}
      <button
        type="button"
        aria-label="关闭气泡"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-cream-deep hover:text-ink"
        onClick={(event) => {
          event.stopPropagation();
          onDismiss(bubble.id);
        }}
      >
        <X size={12} strokeWidth={2.5} />
      </button>
    </div>
  );
}

export function BubbleStack({
  bubbles,
  onDismiss,
  onAction,
  onCardClick,
}: {
  bubbles: PetBubble[];
  onDismiss: (id: string) => void;
  onAction: (bubble: PetBubble, actionType: BubbleActionType) => void;
  onCardClick: (bubble: PetBubble) => void;
}) {
  if (bubbles.length === 0) return null;
  return (
    <>
      {bubbles.map((bubble) => (
        <BubbleCard
          key={bubble.id}
          bubble={bubble}
          onDismiss={onDismiss}
          onAction={onAction}
          onCardClick={onCardClick}
        />
      ))}
    </>
  );
}
