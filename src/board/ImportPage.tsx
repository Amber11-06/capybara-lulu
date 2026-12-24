import { useCallback, useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  FileUp,
  Info,
  LoaderCircle,
  RefreshCw,
  Settings as SettingsIcon,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { api } from "@/lib/api";
import type { DraftTask, Priority } from "@/lib/types";
import { addMinutesToTime, formatDateTime } from "@/lib/time";
import { validateDraftTasks } from "@/lib/schema";
import { cn } from "@/lib/utils";
import { toast, useBoardStore } from "@/store/boardStore";

const SUPPORTED = ["xlsx", "xls", "xlsm", "docx", "md", "txt", "ics", "csv"];

function DraftRow({
  draft,
  selected,
  onToggle,
  onChange,
  onRemove,
}: {
  draft: DraftTask;
  selected: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<DraftTask>) => void;
  onRemove: () => void;
}) {
  const low = draft.confidence === "low";
  return (
    <div
      className={cn(
        "rounded-2xl border bg-paper p-2.5 transition-colors",
        low ? "border-[#efcf9f] bg-[#fffaf0]" : "border-line",
        !selected && "opacity-55",
      )}
    >
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggle}
          aria-label={`选择 ${draft.title}`}
          className="h-3.5 w-3.5 shrink-0 accent-[#e6853f]"
        />
        <input
          value={draft.title}
          onChange={(event) => onChange({ title: event.target.value })}
          maxLength={200}
          className="h-8 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1.5 text-[12px] font-extrabold text-ink outline-none transition-colors hover:border-line focus:border-brand/40 focus:bg-white"
        />
        {low ? (
          <span className="shrink-0 rounded-full bg-[#fbead0] px-2 py-0.5 text-[9px] font-extrabold text-[#a56b20]">
            需确认
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-leaf-soft px-2 py-0.5 text-[9px] font-extrabold text-[#4f7a4d]">
            <CheckCircle2 size={9} />
            已识别
          </span>
        )}
        <button
          type="button"
          aria-label="移除这条草稿"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-[#f8e5e0] hover:text-[#b34e3d]"
          onClick={onRemove}
        >
          <Trash2 size={12} />
        </button>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 pl-5 text-[10px] font-bold text-muted">
        <label className="inline-flex items-center gap-1">
          日期
          <input
            type="date"
            value={draft.date}
            onChange={(event) => onChange({ date: event.target.value })}
            className="h-7 rounded-lg border border-line bg-white/70 px-1.5 text-[10px] font-bold text-ink outline-none focus:border-brand/50"
          />
        </label>
        <label className="inline-flex items-center gap-1">
          开始
          <input
            type="time"
            value={draft.start}
            onChange={(event) =>
              onChange({
                start: event.target.value,
                end: addMinutesToTime(event.target.value || draft.start, draft.plannedMinutes),
              })
            }
            className="h-7 rounded-lg border border-line bg-white/70 px-1.5 text-[10px] font-bold text-ink outline-none focus:border-brand/50"
          />
        </label>
        <span className="text-faint">至 {draft.end}</span>
        <label className="inline-flex items-center gap-1">
          时长
          <input
            type="number"
            min={1}
            max={1440}
            value={draft.plannedMinutes}
            onChange={(event) => {
              const minutes = Math.max(1, Math.min(1440, Number(event.target.value) || 1));
              onChange({
                plannedMinutes: minutes,
                end: addMinutesToTime(draft.start, minutes),
              });
            }}
            className="h-7 w-12 rounded-lg border border-line bg-white/70 px-1.5 text-center text-[10px] font-bold text-ink outline-none focus:border-brand/50"
          />
          分
        </label>
        <label className="inline-flex items-center gap-1">
          优先级
          <select
            value={draft.priority}
            onChange={(event) => onChange({ priority: event.target.value as Priority })}
            className="h-7 rounded-lg border border-line bg-white/70 px-1.5 text-[10px] font-bold text-ink outline-none focus:border-brand/50"
          >
            <option value="low">低</option>
            <option value="normal">普通</option>
            <option value="high">高</option>
          </select>
        </label>
        <label className="inline-flex min-w-[175px] flex-1 items-center gap-1">
          重复
          <input
            value={draft.repeat ?? ""}
            onChange={(event) => onChange({ repeat: event.target.value.trim() ? event.target.value : null })}
            placeholder="如 FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR（留空不重复）"
            className="h-7 min-w-0 flex-1 rounded-lg border border-line bg-white/70 px-1.5 font-mono text-[9px] font-semibold text-ink outline-none placeholder:font-sans placeholder:text-[9px] placeholder:font-medium placeholder:text-faint focus:border-brand/50"
          />
        </label>
      </div>
      {draft.notes && (
        <div className="mt-1 line-clamp-1 pl-5 text-[9.5px] font-semibold text-faint" title={draft.notes}>
          备注：{draft.notes}
        </div>
      )}
    </div>
  );
}

export function ImportPage() {
  const settings = useBoardStore((state) => state.settings);
  const documents = useBoardStore((state) => state.documents);
  const openSettings = useBoardStore((state) => state.openSettings);
  const setView = useBoardStore((state) => state.setView);
  const refreshDocuments = useBoardStore((state) => state.refreshDocuments);
  const llmEnabled = Boolean(
    settings?.llmApiKey.trim() && settings?.llmBaseUrl.trim() && settings?.llmModel.trim(),
  );

  const [importing, setImporting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [docId, setDocId] = useState<number | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [drafts, setDrafts] = useState<DraftTask[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [usedLlm, setUsedLlm] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);

  const selectedCount = useMemo(
    () => drafts.reduce((count, draft) => count + (selected.has(draft.id) ? 1 : 0), 0),
    [drafts, selected],
  );

  const pickFile = useCallback(async () => {
    if (importing || confirming) return;
    try {
      const picked = await open({
        multiple: false,
        directory: false,
        filters: [
          {
            name: "日程文档",
            extensions: SUPPORTED,
          },
        ],
      });
      if (typeof picked !== "string") return;
      setImporting(true);
      setError(null);
      try {
        const result = await api.importDocument(picked);
        setDocId(result.doc.id);
        setFileName(result.doc.filename);
        setDrafts(result.tasks);
        setSelected(new Set(result.tasks.map((task) => task.id)));
        setUsedLlm(result.usedLlm);
        setWarnings(result.warnings);
        void refreshDocuments();
        if (result.tasks.length === 0) {
          toast("没有识别出任务，可以检查文档内容或配置 LLM", "info");
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "导入文档失败";
        setError(message);
        toast(message, "error");
      } finally {
        setImporting(false);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "无法打开文件选择器";
      setError(message);
      toast(message, "error");
    }
  }, [confirming, importing, refreshDocuments]);

  const updateDraft = (id: string, patch: Partial<DraftTask>) => {
    setDrafts((previous) => previous.map((draft) => (draft.id === id ? { ...draft, ...patch } : draft)));
  };

  const removeDraft = (id: string) => {
    setDrafts((previous) => previous.filter((draft) => draft.id !== id));
    setSelected((previous) => {
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
  };

  const toggle = (id: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = drafts.length > 0 && selectedCount === drafts.length;

  const confirm = async () => {
    if (confirming) return;
    const chosen = drafts.filter((draft) => selected.has(draft.id));
    if (chosen.length === 0) {
      toast("至少选中一条要导入的任务", "error");
      return;
    }
    const parsed = validateDraftTasks(chosen);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const target = issue?.path?.length ? String(issue.path[0]) : "任务";
      toast(`请检查草稿：${target} ${issue?.message ?? "格式不正确"}`, "error");
      return;
    }
    setConfirming(true);
    try {
      const result = await api.importConfirm(docId, chosen);
      toast(
        `已导入 ${result.cardIds.length} 个任务，生成 ${result.instanceCount} 个日程${result.skipped > 0 ? `（跳过 ${result.skipped} 条过去/无效）` : ""}`,
        "success",
      );
      setDocId(null);
      setDrafts([]);
      setSelected(new Set());
      setWarnings([]);
      setUsedLlm(false);
      setFileName("");
      await refreshDocuments();
      setView("board");
    } catch (err) {
      const message = err instanceof Error ? err.message : "导入任务失败";
      setError(message);
      toast(message, "error");
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col px-5 pb-3 pt-4">
      <div className="flex shrink-0 items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[19px] font-extrabold tracking-[-0.02em] text-ink">导入日程</h1>
            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[9.5px] font-extrabold text-brand-dark">
              人工确认后才落库
            </span>
          </div>
          <div className="mt-0.5 text-[10.5px] font-semibold text-muted">
            文本抽取 → 结构化草稿 → 你确认 → 生成任务卡与未来 14 天日程
          </div>
        </div>
        <button
          type="button"
          className={cn(
            "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[10.5px] font-extrabold transition-colors",
            llmEnabled
              ? "border-[#c5d9bf] bg-leaf-soft text-[#4f7a4d]"
              : "border-line bg-paper text-muted hover:border-line-strong hover:text-ink",
          )}
          onClick={openSettings}
          title="配置 LLM"
        >
          {llmEnabled ? <Sparkles size={12} /> : <SettingsIcon size={12} />}
          {llmEnabled ? "LLM 解析已开启" : "未配置 LLM · 使用本地规则"}
        </button>
      </div>

      {drafts.length === 0 ? (
        <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3">
          <button
            type="button"
            onClick={() => void pickFile()}
            disabled={importing}
            className="group relative flex min-h-0 flex-1 flex-col items-center justify-center rounded-[24px] border border-dashed border-[#d8c6b0] bg-paper/80 px-5 text-center transition-all hover:border-brand/50 hover:bg-paper disabled:cursor-wait"
          >
            {importing ? (
              <>
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-soft text-brand-dark">
                  <LoaderCircle size={26} className="animate-spin" />
                </div>
                <div className="mt-3 text-[15px] font-extrabold text-ink">噜噜正在读文档…</div>
                <div className="mt-1 max-w-[360px] text-[10.5px] leading-relaxed text-muted">
                  {llmEnabled
                    ? "正在本地抽取文本并交给 LLM 结构化，复杂文档可能需要几十秒。"
                    : "正在本地抽取文本并用规则识别日程，不会上传任何数据。"}
                </div>
              </>
            ) : (
              <>
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f6ecdd] text-brand-dark transition-transform group-hover:-translate-y-0.5">
                  <Upload size={25} strokeWidth={1.9} />
                </div>
                <div className="mt-3 text-[16px] font-extrabold text-ink">选择一份日程文件</div>
                <div className="mt-1 max-w-[400px] text-[10.5px] leading-relaxed text-muted">
                  支持课表、计划表、任务清单和日历文件。导入后会先展示草稿，确认前不会写入你的看板。
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                  {["xlsx", "docx", "md / txt", "ics"].map((item) => (
                    <span
                      key={item}
                      className="rounded-full border border-line bg-paper px-2.5 py-1 text-[9.5px] font-extrabold text-muted"
                    >
                      {item}
                    </span>
                  ))}
                </div>
                <div className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[11.5px] font-extrabold text-paper transition-colors group-hover:bg-brand-dark">
                  <FileUp size={13} />
                  选择文件
                </div>
                <div className="mt-2 text-[9px] font-semibold text-faint">
                  PDF 与图片 OCR 不在本期范围；可先导出为 docx / xlsx / 文本后再试
                </div>
              </>
            )}
          </button>

          {error && (
            <div className="flex shrink-0 items-start gap-2 rounded-2xl border border-[#efc9c0] bg-[#fdf0ec] px-3 py-2 text-[11px] font-bold text-[#b34e3d]">
              <AlertCircle size={14} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {documents.length > 0 && (
            <div className="shrink-0 rounded-2xl border border-line bg-paper/70 px-3 py-2">
              <div className="flex items-center gap-1.5 text-[9.5px] font-extrabold tracking-wide text-faint">
                <FileText size={11} />
                最近导入的文档
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {documents.slice(0, 3).map((doc) => (
                  <span
                    key={doc.id}
                    className="inline-flex max-w-[210px] items-center gap-1.5 rounded-full border border-line bg-paper px-2.5 py-1 text-[9.5px] font-bold text-muted"
                    title={`${doc.filename} · ${formatDateTime(doc.createdAt)}`}
                  >
                    <FileText size={10} className="shrink-0 text-faint" />
                    <span className="truncate">{doc.filename}</span>
                    <span className="shrink-0 text-faint">{doc.draftCount} 条</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3 flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-2xl border border-line bg-paper px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-dark">
                {fileName.toLowerCase().endsWith(".xlsx") || fileName.toLowerCase().endsWith(".xls") ? (
                  <FileSpreadsheet size={13} />
                ) : (
                  <FileText size={13} />
                )}
              </div>
              <div className="min-w-0">
                <div className="max-w-[210px] truncate text-[11.5px] font-extrabold text-ink" title={fileName}>
                  {fileName}
                </div>
                <div className="text-[9px] font-semibold text-faint">
                  {drafts.length} 条草稿 · {usedLlm ? "LLM 结构化" : "本地规则识别"} · 已选 {selectedCount} 条
                </div>
              </div>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                className="inline-flex h-7 items-center gap-1 rounded-full border border-line px-2.5 text-[10px] font-extrabold text-muted transition-colors hover:bg-cream hover:text-ink disabled:opacity-50"
                onClick={() => void pickFile()}
                disabled={importing || confirming}
              >
                <RefreshCw size={11} />
                重新选择
              </button>
              <button
                type="button"
                className="inline-flex h-7 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[10.5px] font-extrabold text-paper transition-colors hover:bg-brand-dark disabled:opacity-50"
                onClick={() => void confirm()}
                disabled={confirming || importing || selectedCount === 0}
              >
                {confirming ? <LoaderCircle size={11} className="animate-spin" /> : <CheckCircle2 size={12} />}
                {confirming ? "正在导入…" : `确认导入 ${selectedCount} 条`}
              </button>
            </div>
          </div>

          {error && (
            <div className="mt-2 flex shrink-0 items-start gap-2 rounded-2xl border border-[#efc9c0] bg-[#fdf0ec] px-3 py-2 text-[10.5px] font-bold text-[#b34e3d]">
              <AlertCircle size={13} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="mt-2 flex shrink-0 items-start gap-2 rounded-2xl border border-[#efd9b2] bg-[#fff8e9] px-3 py-2 text-[10px] font-bold leading-relaxed text-[#906a2e]">
              <Info size={13} className="mt-0.5 shrink-0" />
              <div className="space-y-0.5">
                {warnings.slice(0, 3).map((warning, index) => (
                  <div key={index}>{warning}</div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-2 flex shrink-0 items-center justify-between px-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-[10px] font-bold text-muted">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={() => {
                  if (allSelected) setSelected(new Set());
                  else setSelected(new Set(drafts.map((draft) => draft.id)));
                }}
                className="h-3.5 w-3.5 accent-[#e6853f]"
              />
              {allSelected ? "取消全选" : "全选"}
            </label>
            <span className="text-[9.5px] font-semibold text-faint">
              低置信度会高亮，确认前都可以修改或取消勾选
            </span>
          </div>

          <div className="scroll-thin mt-1.5 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
            {drafts.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-[#fbf7f1] p-5 text-center">
                <img src="/lulu-face.png" alt="" className="h-10 w-10 rounded-full opacity-30" />
                <div className="mt-2 text-[12px] font-extrabold text-ink">没有识别出可确认的任务</div>
                <div className="mt-1 max-w-[340px] text-[10px] leading-relaxed text-muted">
                  可以换一份更清晰的文档，或者打开设置配置 LLM 后再试。
                </div>
                <button
                  type="button"
                  className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-4 text-[11px] font-extrabold text-paper hover:bg-brand-dark"
                  onClick={() => void pickFile()}
                >
                  <RefreshCw size={12} />
                  换一份文档
                </button>
              </div>
            ) : (
              drafts.map((draft) => (
                <DraftRow
                  key={draft.id}
                  draft={draft}
                  selected={selected.has(draft.id)}
                  onToggle={() => toggle(draft.id)}
                  onChange={(patch) => updateDraft(draft.id, patch)}
                  onRemove={() => removeDraft(draft.id)}
                />
              ))
            )}
          </div>
        </div>
      )}

      {importing && drafts.length > 0 && (
        <div className="absolute inset-0 z-20 flex items-center justify-center rounded-[24px] bg-cream/70 backdrop-blur-[1px]">
          <div className="flex items-center gap-2 rounded-full border border-line bg-paper px-4 py-2 text-[11.5px] font-bold text-muted shadow-sm">
            <LoaderCircle size={14} className="animate-spin" />
            正在读取新文档…
          </div>
        </div>
      )}
    </div>
  );
}
