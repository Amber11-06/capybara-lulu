import { describe, expect, it } from "vitest";
import { findCard, groupBoard, moveCardLocal, totalCards } from "./board";
import type { BoardData, KanbanCard } from "./types";

function card(id: number, status: KanbanCard["status"], sortOrder = id * 1000): KanbanCard {
  return {
    id,
    code: `ROOT-${id}`,
    title: `任务 ${id}`,
    status,
    assignee: "我",
    subtaskDone: 0,
    subtaskTotal: 0,
    sortOrder,
    plannedSeconds: 1800,
    effectiveSeconds: 0,
    priority: "normal",
    notes: "",
    sourceDocId: null,
    sourceDocName: null,
    createdAt: "2026-12-23T00:00:00.000Z",
    updatedAt: "2026-12-23T00:00:00.000Z",
    completedAt: null,
  };
}

const board: BoardData = {
  backlog: [card(1, "backlog")],
  todo: [card(2, "todo"), card(3, "todo")],
  doing: [],
  done: [card(4, "done")],
};

describe("board helpers", () => {
  it("groups cards into the four columns", () => {
    const columns = groupBoard(board);
    expect(columns.todo.map((item) => item.id)).toEqual([2, 3]);
    expect(totalCards(columns)).toBe(4);
  });

  it("moves a card optimistically to a new column and index", () => {
    const columns = groupBoard(board);
    const next = moveCardLocal(columns, 2, "doing", 0);
    expect(next.todo.map((item) => item.id)).toEqual([3]);
    expect(next.doing.map((item) => item.id)).toEqual([2]);
    expect(next.doing[0].status).toBe("doing");
    expect(findCard(next, 2)?.status).toBe("doing");
  });

  it("reorders within a column", () => {
    const columns = groupBoard(board);
    const next = moveCardLocal(columns, 2, "todo", 1);
    expect(next.todo.map((item) => item.id)).toEqual([3, 2]);
  });
});
