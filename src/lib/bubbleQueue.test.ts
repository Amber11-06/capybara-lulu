import { describe, expect, it } from "vitest";
import {
  emptyBubbleQueue,
  enqueueBubble,
  enqueueMany,
  MAX_VISIBLE_BUBBLES,
  removeBubble,
} from "./bubbleQueue";
import type { PetBubble } from "./types";

function bubble(id: string): PetBubble {
  return {
    id,
    kind: "remind",
    time: "08:00",
    title: "该开始啦",
    body: "计划 40 分钟",
    action: "start",
    actionLabel: "开始",
    cardId: 1,
    instanceId: 1,
    createdAt: "2026-12-23T00:00:00.000Z",
  };
}

describe("bubbleQueue", () => {
  it("shows at most two bubbles and queues the rest", () => {
    let state = emptyBubbleQueue();
    state = enqueueMany(state, [bubble("a"), bubble("b"), bubble("c"), bubble("d")]);
    expect(state.visible.map((item) => item.id)).toEqual(["a", "b"]);
    expect(state.queued.map((item) => item.id)).toEqual(["c", "d"]);
    expect(MAX_VISIBLE_BUBBLES).toBe(2);
  });

  it("promotes the next queued bubble when one is dismissed", () => {
    let state = enqueueMany(emptyBubbleQueue(), [bubble("a"), bubble("b"), bubble("c")]);
    state = removeBubble(state, "a");
    expect(state.visible.map((item) => item.id)).toEqual(["b", "c"]);
    expect(state.queued).toEqual([]);
  });

  it("ignores duplicate ids and never leaks removed bubbles", () => {
    let state = enqueueBubble(emptyBubbleQueue(), bubble("a"));
    state = enqueueBubble(state, bubble("a"));
    expect(state.visible).toHaveLength(1);
    state = removeBubble(state, "missing");
    expect(state.visible).toHaveLength(1);
    state = removeBubble(state, "a");
    expect(state.visible).toHaveLength(0);
  });
});
