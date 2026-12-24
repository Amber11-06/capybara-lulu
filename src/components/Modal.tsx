import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = "max-w-[560px]",
  bodyClassName,
  closeOnBackdrop = true,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
  bodyClassName?: string;
  closeOnBackdrop?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      className="fade-slide-up fixed inset-0 z-[100] flex items-center justify-center bg-[#3b2818]/28 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          "flex max-h-full w-full flex-col overflow-hidden rounded-[24px] border border-line bg-paper shadow-[0_24px_80px_rgba(70,43,18,0.26),0_2px_8px_rgba(70,43,18,0.08)]",
          width,
        )}
      >
        {(title || subtitle) && (
          <div className="flex items-start gap-3 border-b border-line/70 px-5 py-4">
            <div className="min-w-0 flex-1">
              {title && <div className="text-[16px] font-extrabold tracking-tight text-ink">{title}</div>}
              {subtitle && <div className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{subtitle}</div>}
            </div>
            <button
              type="button"
              aria-label="关闭"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-cream-deep hover:text-ink"
              onClick={onClose}
            >
              <X size={15} strokeWidth={2.4} />
            </button>
          </div>
        )}
        <div className={cn("min-h-0 flex-1 overflow-y-auto scroll-thin px-5 py-4", bodyClassName)}>
          {children}
        </div>
        {footer && <div className="border-t border-line/70 bg-[#fbf7f1] px-5 py-3.5">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "确认",
  cancelLabel = "取消",
  danger = false,
  busy = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={busy ? () => undefined : onCancel}
      title={title}
      width="max-w-[420px]"
      closeOnBackdrop={!busy}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            className="h-9 rounded-full border border-line px-4 text-[12.5px] font-bold text-muted transition-colors hover:bg-cream hover:text-ink disabled:opacity-50"
            onClick={onCancel}
            disabled={busy}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={cn(
              "h-9 rounded-full px-5 text-[12.5px] font-extrabold text-paper transition-all active:scale-[0.98] disabled:opacity-60",
              danger ? "bg-[#c45645] hover:bg-[#ad4435]" : "bg-ink hover:bg-brand-dark",
            )}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "处理中…" : confirmLabel}
          </button>
        </div>
      }
    >
      <div className="text-[12.5px] leading-6 text-muted">{description}</div>
    </Modal>
  );
}
