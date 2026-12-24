import type { PetBubble } from "./types";

export const MAX_VISIBLE_BUBBLES = 2;

export interface BubbleQueueState {
  visible: PetBubble[];
  queued: PetBubble[];
}

export function emptyBubbleQueue(): BubbleQueueState {
  return { visible: [], queued: [] };
}

/**
 * 加入一条气泡：同屏最多 2 条，其余排队。相同 id 不会重复加入。
 */
export function enqueueBubble(state: BubbleQueueState, bubble: PetBubble): BubbleQueueState {
  if (
    state.visible.some((item) => item.id === bubble.id) ||
    state.queued.some((item) => item.id === bubble.id)
  ) {
    return state;
  }
  if (state.visible.length < MAX_VISIBLE_BUBBLES) {
    return { visible: [...state.visible, bubble], queued: state.queued };
  }
  return { visible: state.visible, queued: [...state.queued, bubble] };
}

/** 移除一条气泡（自动消失 / 用户点击 / 操作完成），并补位。 */
export function removeBubble(state: BubbleQueueState, id: string): BubbleQueueState {
  let visible = state.visible;
  let queued = state.queued;
  const visibleIndex = visible.findIndex((item) => item.id === id);
  if (visibleIndex >= 0) {
    visible = visible.filter((item) => item.id !== id);
  } else {
    const queuedIndex = queued.findIndex((item) => item.id === id);
    if (queuedIndex < 0) return state;
    queued = queued.filter((item) => item.id !== id);
  }
  while (visible.length < MAX_VISIBLE_BUBBLES && queued.length > 0) {
    visible = [...visible, queued[0]];
    queued = queued.slice(1);
  }
  return { visible, queued };
}

export function enqueueMany(
  state: BubbleQueueState,
  bubbles: PetBubble[],
): BubbleQueueState {
  return bubbles.reduce((acc, bubble) => enqueueBubble(acc, bubble), state);
}

export function removeAll(state: BubbleQueueState, ids: string[]): BubbleQueueState {
  return ids.reduce((acc, id) => removeBubble(acc, id), state);
}
