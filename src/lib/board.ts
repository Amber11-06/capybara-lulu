import type { BoardData, CardStatus, KanbanCard } from "./types";

export const COLUMN_ORDER: CardStatus[] = ["backlog", "todo", "doing", "done"];

export const COLUMN_META: Record<
  CardStatus,
  { label: string; hint: string; dot: string; tint: string; badge: string }
> = {
  backlog: {
    label: "待规划",
    hint: "先记下来，慢慢想",
    dot: "bg-[#B9A48E]",
    tint: "bg-[#F1E8DC]",
    badge: "text-[#8A7057]",
  },
  todo: {
    label: "待办",
    hint: "排好队，一件件来",
    dot: "bg-[#E5A13D]",
    tint: "bg-[#F7E8D0]",
    badge: "text-[#A36B1D]",
  },
  doing: {
    label: "进行中",
    hint: "此刻只做这一件事",
    dot: "bg-[#E9793B]",
    tint: "bg-[#F9E0CF]",
    badge: "text-[#B34E1C]",
  },
  done: {
    label: "已完成",
    hint: "今天也很努力",
    dot: "bg-[#6F9B6D]",
    tint: "bg-[#E4EFDF]",
    badge: "text-[#4F7A4D]",
  },
};

export type BoardColumns = Record<CardStatus, KanbanCard[]>;

export function emptyColumns(): BoardColumns {
  return { backlog: [], todo: [], doing: [], done: [] };
}

export function groupBoard(board: BoardData): BoardColumns {
  return {
    backlog: [...board.backlog],
    todo: [...board.todo],
    doing: [...board.doing],
    done: [...board.done],
  };
}

export function findCard(columns: BoardColumns, cardId: number): { card: KanbanCard; status: CardStatus; index: number } | null {
  for (const status of COLUMN_ORDER) {
    const index = columns[status].findIndex((card) => card.id === cardId);
    if (index >= 0) return { card: columns[status][index], status, index };
  }
  return null;
}

/** 在本地乐观地把卡片移动到目标列 / 目标位置（不修改旧对象）。 */
export function moveCardLocal(
  columns: BoardColumns,
  cardId: number,
  toStatus: CardStatus,
  toIndex: number,
): BoardColumns {
  const found = findCard(columns, cardId);
  if (!found) return columns;
  const next: BoardColumns = {
    backlog: [...columns.backlog],
    todo: [...columns.todo],
    doing: [...columns.doing],
    done: [...columns.done],
  };
  const [card] = next[found.status].splice(found.index, 1);
  const index = Math.max(0, Math.min(toIndex, next[toStatus].length));
  const moved = { ...card, status: toStatus };
  next[toStatus].splice(index, 0, moved);
  return next;
}

export function totalCards(columns: BoardColumns): number {
  return COLUMN_ORDER.reduce((sum, status) => sum + columns[status].length, 0);
}

export function sortCardsByUpdated(cards: KanbanCard[]): KanbanCard[] {
  return [...cards].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
