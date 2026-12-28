import { useEffect, useRef, useState } from "react";
import {
  LoaderCircle,
  MessageCircle,
  Send,
  Settings as SettingsIcon,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmDialog } from "@/components/Modal";
import { cn } from "@/lib/utils";
import { useBoardStore } from "@/store/boardStore";
import { useChatStore, type ChatUiMessage } from "@/store/chatStore";

const QUICK_PROMPTS = ["今天还剩什么？", "帮我理一下今天的安排", "给我一句鼓励"];

function MessageBubble({ message }: { message: ChatUiMessage }) {
  const mine = message.role === "user";
  return (
    <div className={cn("flex items-end gap-2", mine ? "justify-end" : "justify-start")}>
      {!mine && (
        <img
          src="/lulu-face.png"
          alt=""
          className="mb-0.5 h-7 w-7 shrink-0 rounded-full border border-[#ead9c0] bg-[#f8e6c2] object-cover"
        />
      )}
      <div
        className={cn(
          "max-w-[78%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-[12px] leading-[1.65] shadow-[0_2px_8px_rgba(85,55,26,0.05)]",
          mine
            ? "rounded-br-md bg-[#3f2b1e] font-semibold text-paper"
            : "rounded-bl-md border border-[#ead9c0] bg-white/85 font-medium text-ink",
        )}
      >
        {message.content}
      </div>
    </div>
  );
}

function TypingBubble() {
  return (
    <div className="flex items-end gap-2">
      <img
        src="/lulu-face.png"
        alt=""
        className="mb-0.5 h-7 w-7 shrink-0 rounded-full border border-[#ead9c0] bg-[#f8e6c2] object-cover"
      />
      <div className="flex h-9 items-center gap-1 rounded-2xl rounded-bl-md border border-[#ead9c0] bg-white/85 px-3.5">
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand"
            style={{ animationDelay: `${index * 140}ms` }}
          />
        ))}
      </div>
    </div>
  );
}

export function ChatPage() {
  const settings = useBoardStore((state) => state.settings);
  const openSettings = useBoardStore((state) => state.openSettings);
  const messages = useChatStore((state) => state.messages);
  const sending = useChatStore((state) => state.sending);
  const error = useChatStore((state) => state.error);
  const send = useChatStore((state) => state.send);
  const clear = useChatStore((state) => state.clear);
  const clearError = useChatStore((state) => state.clearError);

  const [draft, setDraft] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const configured = Boolean(
    settings?.llmBaseUrl.trim() && settings?.llmModel.trim() && settings?.llmApiKey.trim(),
  );
  const autoQuips = configured && Boolean(settings?.llmPetQuips);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: messages.length > 1 ? "smooth" : "auto" });
  }, [messages.length, sending, error]);

  useEffect(() => {
    if (configured) inputRef.current?.focus();
  }, [configured]);

  const submit = (text: string = draft) => {
    const content = text.trim();
    if (!content || sending || !configured) return;
    setDraft("");
    void send(content);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  if (!settings) {
    return (
      <div className="flex h-full items-center justify-center text-[11.5px] font-bold text-muted">
        正在读取设置…
      </div>
    );
  }

  return (
    <section className="relative flex h-full min-h-0 flex-col overflow-hidden bg-[#f8f4ee]">
      <div className="pointer-events-none absolute -left-24 top-10 h-56 w-56 rounded-full bg-[#f5d7a8]/30 blur-3xl" />
      <div className="pointer-events-none absolute -right-20 bottom-0 h-64 w-64 rounded-full bg-[#e9c9bd]/25 blur-3xl" />

      <div className="relative mx-auto flex h-full min-h-0 w-full max-w-[820px] flex-col px-4 pb-2 pt-3">
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-[#f8e6c2] ring-2 ring-white/80">
            <img
              src="/lulu-face.png"
              alt=""
              className="h-10 w-10 translate-y-[5px] object-cover"
              draggable={false}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[13px] font-extrabold text-ink">
              和噜噜聊聊
              <span className="inline-flex items-center gap-1 rounded-full bg-[#f3e7d4] px-2 py-0.5 text-[9px] font-extrabold text-[#9a703c]">
                <Sparkles size={10} />
                LLM
              </span>
            </div>
            <div className="mt-0.5 truncate text-[10px] font-semibold text-muted">
              {configured
                ? `当前模型：${settings.llmModel} · 会参考今天的任务与当前计时`
                : "还没有配置 LLM，先到设置里接入模型"}
            </div>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[9.5px] font-extrabold transition-colors",
                autoQuips
                  ? "border-leaf/30 bg-leaf-soft text-[#5b7a52]"
                  : "border-line bg-paper text-muted hover:border-line-strong",
              )}
              onClick={openSettings}
              title="在设置 → LLM 中管理自动短句"
            >
              <Sparkles size={10} />
              自动短句 {autoQuips ? "开" : "关"}
            </button>
            <button
              type="button"
              aria-label="清空对话"
              title="清空对话"
              className="flex h-7 w-7 items-center justify-center rounded-full text-faint transition-colors hover:bg-[#f2e8dc] hover:text-ink disabled:opacity-35"
              onClick={() => setConfirmClear(true)}
              disabled={messages.length === 0 || sending}
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex min-h-0 flex-1 flex-col rounded-2xl border border-[#ead9c0]/80 bg-white/45 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
          <div className="chat-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-0.5 pb-1">
            {messages.length === 0 && !sending && (
              <div className="flex flex-1 flex-col items-center justify-center px-6 py-4 text-center">
                {configured ? (
                  <>
                    <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-[#f8e6c2] ring-4 ring-white/70">
                      <img
                        src="/lulu-face.png"
                        alt=""
                        className="h-[74px] w-[74px] translate-y-[8px] object-cover"
                        draggable={false}
                      />
                    </div>
                    <div className="mt-3 text-[13px] font-extrabold text-ink">嗨，我是噜噜。</div>
                    <p className="mt-1 max-w-[420px] text-[11px] font-semibold leading-relaxed text-muted">
                      可以问我今天还剩什么、现在该先做什么，或者只是随便聊聊。我会参考你此刻的计时和今日任务，但不会擅自改动它们。
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f5e8d5] text-[#bb8147]">
                      <MessageCircle size={22} strokeWidth={2.2} />
                    </div>
                    <div className="mt-2.5 text-[13px] font-extrabold text-ink">先接入你的 LLM</div>
                    <p className="mt-1 max-w-[400px] text-[11px] font-semibold leading-relaxed text-muted">
                      到「设置 → LLM」填写一个 OpenAI 兼容的 Base URL、Model 和 API Key，就能和噜噜聊天，也可以打开自动短句。
                    </p>
                  </>
                )}
              </div>
            )}

            {messages.map((message) => (
              <MessageBubble key={message.id} message={message} />
            ))}
            {sending && <TypingBubble />}

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-[#efc9c0] bg-[#fdf0ec] px-3 py-2 text-[10.5px] font-bold leading-relaxed text-[#a24a3c]">
                <span className="min-w-0 flex-1 break-words">噜噜没有接上话：{error}</span>
                <button
                  type="button"
                  aria-label="关闭提示"
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[#bd766a] hover:bg-white/70 hover:text-[#8b3f32]"
                  onClick={clearError}
                >
                  <X size={11} />
                </button>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {configured ? (
            <>
              <div className="mt-2 flex shrink-0 flex-wrap items-center gap-1.5">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="rounded-full border border-[#ead9c0] bg-white/65 px-2.5 py-1 text-[9.5px] font-bold text-muted transition-colors hover:border-[#ddc2a4] hover:bg-white hover:text-ink disabled:opacity-45"
                    onClick={() => submit(prompt)}
                    disabled={sending}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex shrink-0 items-end gap-2 rounded-2xl border border-[#e8d5ba] bg-white/85 p-1.5 shadow-[0_4px_16px_rgba(85,55,26,0.06)] focus-within:border-[#d9bb94]">
                <textarea
                  ref={inputRef}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={onKeyDown}
                  rows={2}
                  maxLength={2000}
                  disabled={sending}
                  aria-label="和噜噜说话"
                  placeholder="问问噜噜今天的安排，或者随便聊聊…（Enter 发送，Shift+Enter 换行）"
                  className="min-h-[44px] min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-[12px] font-medium leading-relaxed text-ink outline-none placeholder:text-faint/80 disabled:opacity-60"
                />
                <button
                  type="button"
                  aria-label="发送"
                  title={sending ? "噜噜正在想…" : "发送（Enter）"}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-white shadow-[0_3px_8px_rgba(190,110,44,0.25)] transition-colors hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-40"
                  onClick={() => submit()}
                  disabled={sending || !draft.trim()}
                >
                  {sending ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <Send size={14} />
                  )}
                </button>
              </div>
              <p className="mt-1.5 shrink-0 px-1 text-[9px] font-semibold leading-relaxed text-faint">
                聊天消息与今日任务摘要会发送到你配置的 LLM 服务；对话记录只保存在本机。
              </p>
            </>
          ) : (
            <div className="mt-2 flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-dashed border-[#dfc9ad] bg-white/55 px-3 py-2.5">
              <div className="flex items-center gap-2 text-[10px] font-semibold text-muted">
                <SettingsIcon size={13} />
                配置后即可开始聊天；导入解析也会使用同一份 LLM 配置。
              </div>
              <button
                type="button"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[10.5px] font-extrabold text-paper transition-colors hover:bg-brand-dark"
                onClick={openSettings}
              >
                打开设置
              </button>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="清空和噜噜的对话？"
        description="只会清空这台电脑上保存的聊天记录，不影响任务、计时与 LLM 设置。"
        confirmLabel="清空"
        danger
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          clear();
          setConfirmClear(false);
        }}
      />
    </section>
  );
}
