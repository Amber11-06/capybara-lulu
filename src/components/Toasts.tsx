import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useBoardStore, type ToastKind } from "@/store/boardStore";
import { cn } from "@/lib/utils";

function ToneIcon({ kind }: { kind: ToastKind }) {
  if (kind === "success") return <CheckCircle2 size={15} className="text-leaf" />;
  if (kind === "error") return <AlertCircle size={15} className="text-[#c45645]" />;
  return <Info size={15} className="text-lilac" />;
}

export function Toasts() {
  const toasts = useBoardStore((state) => state.toasts);
  const dismiss = useBoardStore((state) => state.dismissToast);
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[220] flex max-w-[340px] flex-col items-end gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cn(
            "fade-slide-up pointer-events-auto flex w-full items-start gap-2 rounded-2xl border bg-paper px-3 py-2.5 shadow-[0_10px_28px_rgba(76,48,22,0.16)]",
            toast.kind === "error" ? "border-[#ecc5bd]" : "border-line",
          )}
          role="status"
        >
          <div className="mt-0.5 shrink-0">
            <ToneIcon kind={toast.kind} />
          </div>
          <div className="min-w-0 flex-1 text-[11.5px] font-semibold leading-[1.5] text-ink">
            {toast.message}
          </div>
          <button
            type="button"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-faint hover:bg-cream hover:text-ink"
            onClick={() => dismiss(toast.id)}
            aria-label="关闭提示"
          >
            <X size={11} />
          </button>
        </div>
      ))}
    </div>
  );
}
