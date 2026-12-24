import { create } from "zustand";
import type { BaseMood, PetMood } from "@/lib/types";

export type TransientMood = "remind" | "celebrate" | "petted";

export interface TransientState {
  mood: TransientMood;
  startedAt: number;
  duration: number;
  until: number;
  priority: number;
}

export const TRANSIENT_PRIORITY: Record<TransientMood, number> = {
  remind: 90,
  celebrate: 80,
  petted: 70,
};

interface PetStore {
  baseMood: BaseMood;
  transient: TransientState | null;
  dragging: boolean;
  cursorInside: boolean;
  cursorX: number;
  cursorY: number;
  muted: boolean;
  setBaseMood: (mood: BaseMood) => void;
  setDragging: (dragging: boolean) => void;
  setCursor: (inside: boolean, x: number, y: number) => void;
  setMuted: (muted: boolean) => void;
  triggerTransient: (mood: TransientMood, duration: number) => void;
  clearTransient: () => void;
}

export const usePetStore = create<PetStore>((set, get) => ({
  baseMood: "idle",
  transient: null,
  dragging: false,
  cursorInside: false,
  cursorX: 160,
  cursorY: 220,
  muted: false,
  setBaseMood: (baseMood) => set({ baseMood }),
  setDragging: (dragging) => set({ dragging }),
  setCursor: (cursorInside, cursorX, cursorY) => set({ cursorInside, cursorX, cursorY }),
  setMuted: (muted) => set({ muted }),
  triggerTransient: (mood, duration) => {
    const now = performance.now();
    const current = get().transient;
    const activeCurrent = current && current.until > now ? current : null;
    const priority = TRANSIENT_PRIORITY[mood];
    if (activeCurrent && activeCurrent.priority > priority) return;
    set({
      transient: {
        mood,
        startedAt: now,
        duration,
        until: now + duration,
        priority,
      },
    });
  },
  clearTransient: () => set({ transient: null }),
}));

export function effectivePetMood(
  state: Pick<PetStore, "baseMood" | "transient" | "dragging">,
  now: number = performance.now(),
): PetMood {
  if (state.dragging) return "dragged";
  if (state.transient && state.transient.until > now) return state.transient.mood;
  return state.baseMood;
}
