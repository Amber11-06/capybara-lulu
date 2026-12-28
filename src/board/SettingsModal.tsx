import { useEffect, useState, type ReactNode } from "react";
import {
  Database,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Modal, ConfirmDialog } from "@/components/Modal";
import { api } from "@/lib/api";
import type { AppInfo, SettingsPatch } from "@/lib/types";
import { cn } from "@/lib/utils";
import { toast, useBoardStore } from "@/store/boardStore";

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="py-4 first:pt-1 last:pb-0">
      <div className="mb-3">
        <h3 className="text-[12.5px] font-extrabold tracking-[-0.01em] text-ink">{title}</h3>
        {description && <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function NumberField({
  label,
  value,
  onChange,
  suffix,
  min,
  max,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  suffix: string;
  min: number;
  max: number;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-extrabold text-muted">{label}</span>
      <div className="flex h-9 items-center gap-1 rounded-xl border border-line bg-white/70 px-2.5 focus-within:border-brand/50">
        <input
          type="number"
          min={min}
          max={max}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-center text-[12px] font-extrabold text-ink outline-none"
        />
        <span className="shrink-0 text-[10px] font-bold text-faint">{suffix}</span>
      </div>
    </label>
  );
}

function Switch({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className={cn(
        "relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40",
        checked ? "bg-brand" : "bg-[#d9cbbb]",
      )}
      onClick={() => onChange(!checked)}
    >
      <span
        className={cn(
          "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all",
          checked ? "left-[22px]" : "left-0.5",
        )}
      />
    </button>
  );
}

export function SettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useBoardStore((state) => state.settings);
  const setSettings = useBoardStore((state) => state.setSettings);
  const refreshTimer = useBoardStore((state) => state.refreshTimer);
  const refreshDocuments = useBoardStore((state) => state.refreshDocuments);
  const setView = useBoardStore((state) => state.setView);

  const [pre, setPre] = useState("5");
  const [end, setEnd] = useState("2");
  const [strong, setStrong] = useState("5");
  const [idle, setIdle] = useState("3");
  const [prefix, setPrefix] = useState("ROOT");
  const [muted, setMuted] = useState(false);
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [autoQuips, setAutoQuips] = useState(true);
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    if (!open) return;
    if (settings) {
      setPre(String(settings.preRemindMinutes));
      setEnd(String(settings.endRemindMinutes));
      setStrong(String(settings.strongDelayMinutes));
      setIdle(String(Math.round(settings.idleThresholdSeconds / 60)));
      setPrefix(settings.cardPrefix);
      setMuted(settings.petMuted);
      setBaseUrl(settings.llmBaseUrl);
      setModel(settings.llmModel);
      setApiKey(settings.llmApiKey);
      setAutoQuips(settings.llmPetQuips);
    }
    setShowKey(false);
    setError(null);
    setConfirmReset(false);
    void api
      .appInfo()
      .then(setInfo)
      .catch(() => setInfo(null));
  }, [open]);

  if (!settings) return null;

  const parseNumber = (value: string, fallback: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.round(parsed) : fallback;
  };

  const save = async () => {
    if (busy) return;
    const preValue = parseNumber(pre, settings.preRemindMinutes);
    const endValue = parseNumber(end, settings.endRemindMinutes);
    const strongValue = parseNumber(strong, settings.strongDelayMinutes);
    const idleMinutes = parseNumber(idle, Math.round(settings.idleThresholdSeconds / 60));
    if (preValue < 0 || preValue > 240) return setError("提前预提醒需要在 0 到 240 分钟之间");
    if (endValue < 0 || endValue > 120) return setError("结束前提醒需要在 0 到 120 分钟之间");
    if (strongValue < 1 || strongValue > 180) return setError("强提醒延迟需要在 1 到 180 分钟之间");
    if (idleMinutes < 1 || idleMinutes > 120) return setError("空闲阈值需要在 1 到 120 分钟之间");
    const cleanPrefix = prefix.trim().toUpperCase();
    if (!/^[A-Z0-9_-]+$/.test(cleanPrefix)) {
      return setError("卡片前缀只能包含字母、数字、下划线和连字符");
    }
    setBusy(true);
    setError(null);
    const patch: SettingsPatch = {
      preRemindMinutes: preValue,
      endRemindMinutes: endValue,
      strongDelayMinutes: strongValue,
      idleThresholdSeconds: idleMinutes * 60,
      cardPrefix: cleanPrefix,
      petMuted: muted,
      llmBaseUrl: baseUrl.trim(),
      llmModel: model.trim(),
      llmApiKey: apiKey.trim(),
      llmPetQuips: autoQuips,
    };
    try {
      const next = await api.settingsUpdate(patch);
      setSettings(next);
      toast("设置已保存", "success");
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : "保存设置失败";
      setError(message);
      toast(message, "error");
    } finally {
      setBusy(false);
    }
  };

  const seed = async () => {
    if (seeding) return;
    setSeeding(true);
    setError(null);
    try {
      const result = await api.seedDemo();
      toast(result.message, "success");
      await refreshTimer();
      await refreshDocuments();
      onClose();
      setView("board");
    } catch (err) {
      const message = err instanceof Error ? err.message : "载入示例数据失败";
      setError(message);
      toast(message, "error");
    } finally {
      setSeeding(false);
    }
  };

  const reset = async () => {
    if (resetting) return;
    setResetting(true);
    setError(null);
    try {
      await api.resetWorkspace();
      await refreshTimer();
      await refreshDocuments();
      setConfirmReset(false);
      toast("工作区已清空，设置保持不变", "success");
      onClose();
      setView("board");
    } catch (err) {
      const message = err instanceof Error ? err.message : "重置工作区失败";
      setError(message);
      toast(message, "error");
    } finally {
      setResetting(false);
    }
  };

  const useDeepSeek = () => {
    setBaseUrl("https://api.deepseek.com/v1");
    setModel("deepseek-chat");
  };
  const useOpenAI = () => {
    setBaseUrl("https://api.openai.com/v1");
    setModel("gpt-4o-mini");
  };

  return (
    <>
      <Modal
        open={open}
        onClose={() => {
          if (!busy && !seeding) onClose();
        }}
        title="设置"
        subtitle="噜噜的作息、提醒与解析方式，都可以在这里调整。"
        width="max-w-[620px]"
        closeOnBackdrop={!busy && !seeding}
        bodyClassName="px-5 py-1"
        footer={
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 text-[9.5px] font-semibold text-faint">
              <ShieldCheck size={12} />
               默认只保存在本机
            </div>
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
                className="h-9 rounded-full bg-ink px-5 text-[12px] font-extrabold text-paper transition-all hover:bg-brand-dark active:scale-[0.98] disabled:opacity-60"
                onClick={() => void save()}
                disabled={busy}
              >
                {busy ? "正在保存…" : "保存设置"}
              </button>
            </div>
          </div>
        }
      >
        <div className="divide-y divide-line/70">
          <Section
            title="提醒与计时"
            description="提前预提醒、到点提醒、结束前提醒和强提醒都由主进程调度；休眠唤醒后会补发，但不会重复。"
          >
            <div className="grid grid-cols-4 gap-2">
              <NumberField
                label="提前预提醒"
                value={pre}
                onChange={setPre}
                suffix="分钟"
                min={0}
                max={240}
              />
              <NumberField
                label="结束前提醒"
                value={end}
                onChange={setEnd}
                suffix="分钟"
                min={0}
                max={120}
              />
              <NumberField
                label="强提醒延迟"
                value={strong}
                onChange={setStrong}
                suffix="分钟"
                min={1}
                max={180}
              />
              <NumberField
                label="空闲自动暂停"
                value={idle}
                onChange={setIdle}
                suffix="分钟"
                min={1}
                max={120}
              />
            </div>
            <div className="mt-3 flex items-center justify-between rounded-2xl border border-line bg-[#fbf7f1] px-3 py-2.5">
              <div>
                <div className="text-[11.5px] font-extrabold text-ink">静音提醒</div>
                <div className="mt-0.5 text-[10px] leading-relaxed text-muted">
                  关闭系统通知，但气泡和强提醒小窗仍会出现，不会漏掉日程。
                </div>
              </div>
              <Switch checked={muted} onChange={setMuted} />
            </div>
          </Section>

          <Section
            title="LLM 对话与解析（可选）"
            description="配置后：导入文档可优先交给 LLM 做结构化；可以在「聊天」页和噜噜说话；噜噜也会在指定时刻自动生成短句。不配置时导入仍使用本地规则，聊天和自动短句会提示先配置。"
          >
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className="h-7 rounded-full border border-line bg-paper px-3 text-[10px] font-extrabold text-muted transition-colors hover:border-line-strong hover:text-ink"
                onClick={useDeepSeek}
              >
                DeepSeek 预设
              </button>
              <button
                type="button"
                className="h-7 rounded-full border border-line bg-paper px-3 text-[10px] font-extrabold text-muted transition-colors hover:border-line-strong hover:text-ink"
                onClick={useOpenAI}
              >
                OpenAI 预设
              </button>
              <span className="ml-auto inline-flex items-center gap-1 text-[9.5px] font-semibold text-faint">
                <Sparkles size={11} />
                支持任意 OpenAI 兼容接口
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-[10px] font-extrabold text-muted">Base URL</span>
                <input
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  placeholder="https://api.deepseek.com/v1"
                  className="h-9 w-full rounded-xl border border-line bg-white/70 px-2.5 text-[11px] font-bold text-ink outline-none focus:border-brand/50"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] font-extrabold text-muted">Model</span>
                <input
                  value={model}
                  onChange={(event) => setModel(event.target.value)}
                  placeholder="deepseek-chat"
                  className="h-9 w-full rounded-xl border border-line bg-white/70 px-2.5 text-[11px] font-bold text-ink outline-none focus:border-brand/50"
                />
              </label>
            </div>
            <label className="mt-3 block">
              <span className="mb-1 flex items-center gap-1 text-[10px] font-extrabold text-muted">
                <KeyRound size={11} />
                API Key
              </span>
              <div className="flex h-9 items-center gap-1 rounded-xl border border-line bg-white/70 px-2.5 focus-within:border-brand/50">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder="sk-..."
                  autoComplete="off"
                  className="min-w-0 flex-1 bg-transparent text-[11px] font-semibold text-ink outline-none"
                />
                <button
                  type="button"
                  className="flex h-6 w-6 items-center justify-center rounded-full text-faint hover:bg-cream hover:text-ink"
                  onClick={() => setShowKey((value) => !value)}
                  aria-label={showKey ? "隐藏 API Key" : "显示 API Key"}
                >
                  {showKey ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              </div>
              <span className="mt-1 block text-[9.5px] leading-relaxed text-faint">
                仅保存在本机 SQLite 的设置表里，不会写进日志或代码仓库。导入、聊天和自动短句会使用此 Key 调用你配置的接口；聊天消息与任务摘要会发送到该接口，请勿输入敏感信息。换电脑时请重新填写。
              </span>
            </label>
            <div className="mt-3 flex items-center justify-between rounded-2xl border border-line bg-[#fbf7f1] px-3 py-2.5">
              <div>
                <div className="text-[11.5px] font-extrabold text-ink">让噜噜自动说短句</div>
                <div className="mt-0.5 text-[10px] leading-relaxed text-muted">
                  在摸摸噜噜、日程提醒、完成专注时，用 LLM 生成一句短台词显示在气泡里；关闭后不影响聊天和导入。
                </div>
              </div>
              <Switch checked={autoQuips} onChange={setAutoQuips} />
            </div>
          </Section>

          <Section title="工作台" description="卡片编号会自动递增；修改前缀只影响之后新建的任务。">
            <div className="flex items-center gap-3">
              <label className="flex-1">
                <span className="mb-1 block text-[10px] font-extrabold text-muted">卡片前缀</span>
                <input
                  value={prefix}
                  onChange={(event) => setPrefix(event.target.value.toUpperCase())}
                  maxLength={12}
                  className="h-9 w-full rounded-xl border border-line bg-white/70 px-2.5 text-[11px] font-extrabold tracking-wide text-ink outline-none focus:border-brand/50"
                />
              </label>
              <div className="rounded-2xl border border-dashed border-line bg-[#fbf7f1] px-3 py-2 text-[10px] font-semibold text-faint">
                示例编号：
                <span className="font-numeric ml-1 font-extrabold text-ink">
                  {(prefix.trim().toUpperCase() || "ROOT")}-42
                </span>
              </div>
            </div>
          </Section>

          <Section
            title="数据与示例"
            description="噜噜的全部数据都在本机：任务、日程、计时、日报快照和文档原文。"
          >
            <div className="rounded-2xl border border-line bg-[#fbf7f1] px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[9.5px] font-extrabold tracking-wide text-faint">
                <Database size={11} />
                数据库位置
              </div>
              <div className="mt-1 break-all text-[9.5px] font-semibold leading-relaxed text-muted">
                {info?.dbPath ?? "读取中…"}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-paper px-3.5 text-[10.5px] font-extrabold text-muted transition-colors hover:border-line-strong hover:text-ink disabled:opacity-50"
                onClick={() => void seed()}
                disabled={seeding || resetting}
              >
                {seeding ? <LoaderCircle size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                载入示例数据
              </button>
              <button
                type="button"
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#ecc5bd] bg-[#fdf0ec] px-3.5 text-[10.5px] font-extrabold text-[#b34e3d] transition-colors hover:bg-[#fbe5df] disabled:opacity-50"
                onClick={() => setConfirmReset(true)}
                disabled={seeding || resetting}
              >
                <Trash2 size={12} />
                重置工作区
              </button>
              <span className="text-[9px] font-semibold text-faint">
                示例数据只能在工作台为空时载入
              </span>
            </div>
            <div className="mt-3 flex items-center justify-between text-[9px] font-semibold text-faint">
            <span>水豚噜噜 v{info?.version ?? "1.4.0"} · Local-first</span>
              <span>MIT License · Amber11-06</span>
            </div>
          </Section>
        </div>

        {error && (
          <div className="mt-2 rounded-xl border border-[#efc9c0] bg-[#fdf0ec] px-3 py-2 text-[10.5px] font-bold text-[#b34e3d]">
            {error}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmReset}
        title="清空工作区？"
        description="所有任务、日程实例、计时会话、历史日报、文档原文和卡片编号进度都会被删除，设置（包括 LLM Key）会保留。这个操作不能撤销。"
        confirmLabel="确认清空"
        danger
        busy={resetting}
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => void reset()}
      />
    </>
  );
}
