import type { BoardFilter, CardStatus } from "@/lib/types";

export interface FilterState {
  status: CardStatus | "all";
  timed: "all" | "recorded" | "running";
  sourceDocId: "all" | number;
  todayOnly: boolean;
}

export const EMPTY_FILTERS: FilterState = {
  status: "all",
  timed: "all",
  sourceDocId: "all",
  todayOnly: false,
};

export function activeFilterCount(filters: FilterState): number {
  let count = 0;
  if (filters.status !== "all") count += 1;
  if (filters.timed !== "all") count += 1;
  if (filters.sourceDocId !== "all") count += 1;
  if (filters.todayOnly) count += 1;
  return count;
}

export function hasActiveFilters(filters: FilterState): boolean {
  return activeFilterCount(filters) > 0;
}

export function toBoardFilter(filters: FilterState): BoardFilter | null {
  if (!hasActiveFilters(filters)) return null;
  return {
    status: filters.status === "all" ? null : filters.status,
    timed: filters.timed === "all" ? null : filters.timed,
    sourceDocId: filters.sourceDocId === "all" ? null : filters.sourceDocId,
    todayOnly: filters.todayOnly || undefined,
  };
}

export const STATUS_LABEL: Record<CardStatus, string> = {
  backlog: "待规划",
  todo: "待办",
  doing: "进行中",
  done: "已完成",
};

export function isCardStatus(value: string): value is CardStatus {
  return value === "backlog" || value === "todo" || value === "doing" || value === "done";
}
