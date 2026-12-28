import { create } from "zustand";
import { api } from "@/lib/api";
import type { LlmMessage } from "@/lib/types";

export interface ChatUiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  at: number;
}

const STORAGE_KEY = "capybara-lulu.chat.v1";
const MAX_STORED_MESSAGES = 60;
const MAX_SENT_MESSAGES = 12;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_REPLY_LENGTH = 4000;

function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function loadMessages(): ChatUiMessage[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
      .filter(
        (item) =>
          typeof item.id === "string" &&
          (item.role === "user" || item.role === "assistant") &&
          typeof item.content === "string" &&
          typeof item.at === "number",
      )
      .map((item) => ({
        id: String(item.id),
        role: item.role as ChatUiMessage["role"],
        content: String(item.content).slice(0, MAX_REPLY_LENGTH),
        at: Number(item.at),
      }))
      .slice(-MAX_STORED_MESSAGES);
  } catch {
    return [];
  }
}

function persist(messages: ChatUiMessage[]) {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)));
  } catch {
    // Chat history is a convenience; failing to persist must not break chatting.
  }
}

interface ChatStore {
  messages: ChatUiMessage[];
  sending: boolean;
  error: string | null;
  send: (text: string) => Promise<void>;
  clear: () => void;
  clearError: () => void;
}

export const useChatStore = create<ChatStore>((set, get) => ({
  messages: loadMessages(),
  sending: false,
  error: null,

  send: async (text) => {
    const content = text.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!content || get().sending) return;

    const userMessage: ChatUiMessage = {
      id: newId(),
      role: "user",
      content,
      at: Date.now(),
    };
    const next = [...get().messages, userMessage].slice(-MAX_STORED_MESSAGES);
    persist(next);
    set({ messages: next, sending: true, error: null });

    try {
      const history: LlmMessage[] = next
        .slice(-MAX_SENT_MESSAGES)
        .map(({ role, content: messageContent }) => ({ role, content: messageContent }));
      const reply = await api.petChat(history);
      const assistantMessage: ChatUiMessage = {
        id: newId(),
        role: "assistant",
        content: reply.slice(0, MAX_REPLY_LENGTH),
        at: Date.now(),
      };
      set((state) => {
        const messages = [...state.messages, assistantMessage].slice(-MAX_STORED_MESSAGES);
        persist(messages);
        return { messages, sending: false, error: null };
      });
    } catch (error) {
      set({
        sending: false,
        error: error instanceof Error ? error.message : "噜噜暂时没有回应，再试一次吧。",
      });
    }
  },

  clear: () => {
    persist([]);
    set({ messages: [], sending: false, error: null });
  },

  clearError: () => set({ error: null }),
}));
