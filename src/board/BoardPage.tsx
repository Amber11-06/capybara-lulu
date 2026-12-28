import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragCancelEvent,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import type { UnlistenFn } from "@tauri-apps/api/event";
import {
  ChevronDown,
  Columns3,
  ListFilter,
  LoaderCircle,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { ConfirmDialog } from "@/components/Modal";
import { api, EVENTS, onEvent } from "@/lib/api";
import {
  COLUMN_ORDER,
  emptyColumns,
  findCard,
  groupBoard,
  moveCardLocal,
  totalCards,
  type BoardColumns,
} from "@/lib/board";
import type {
  BoardFilter,
  CardStatus,
  KanbanCard,
  TimerConflict,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { toast, useBoardStore } from "@/store/boardStore";
import { BoardColumn } from "./BoardColumn";
import { CardContent } from "./BoardCard";
import {
  activeFilterCount,
  EMPTY_FILTERS,
  hasActiveFilters,
  isCardStatus,
  STATUS_LABEL,
  toBoardFilter,
  type FilterState,
} from "./helpers";
import { NewCardModal } from "./NewCardModal";
import { CardDetailModal } from "./CardDetailModal";

interface PendingSwitch {
  cardId: number;
  toStatus: CardStatus;
  toIndex: number;
  title: string;
  conflict: TimerConflict;
}

interface DragOrigin {
  status: CardStatus;
  index: number;
}

function readCollapsed(): Partial<Record<CardStatus, boolean>> {
  try {
    const parsed = JSON.parse(localStorage.getItem("lulu.board.collapsed") ?? "{}");
    if (parsed && typeof parsed === "object") {
      return {
        backlog: Boolean(parsed.backlog),
        todo: Boolean(parsed.todo),
        doing: Boolean(parsed.doing),
        done: Boolean(parsed.done),
      };
    }
  } catch {
    // ignore
  }
  return {};
}

function readCompact(): boolean {
  try {
    return localStorage.getItem("lulu.board.compact") === "1";
  } catch {
    return false;
  }
}

function cardIdFromDnd(id: string): number | null {
  if (!id.startsWith("card-")) return null;
  const value = Number(id.slice(5));
  return Number.isFinite(value) ? value : null;
}

function statusFromColumnDnd(id: string): CardStatus | null {
  if (!id.startsWith("column-")) return null;
  const value = id.slice(7);
  return isCardStatus(value) ? value : null;
}

function FilterChip({
  active,
  children,
  onClick,
}: {
  active: boolean;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn(
        "rounded-full border px-2.5 py-1 text-[10.5px] font-bold transition-all",
        active
          ? "border-brand/40 bg-brand-soft text-brand-dark"
          : "border-line bg-paper text-muted hover:border-line-strong hover:text-ink",
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function BoardPage() {
  const timer = useBoardStore((state) => state.timer);
  const activeTimer = timer?.active ?? null;
  const documents = useBoardStore((state) => state.documents);
  const setView = useBoardStore((state) => state.setView);
  const focusCardId = useBoardStore((state) => state.focusCardId);
  const focusNonce = useBoardStore((state) => state.focusNonce);

  const [columns, setColumnsState] = useState<BoardColumns>(emptyColumns);
  const columnsRef = useRef<BoardColumns>(emptyColumns());
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [filterDraft, setFilterDraft] = useState<FilterState>(EMPTY_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Partial<Record<CardStatus, boolean>>>(readCollapsed);
  const [compact, setCompact] = useState(readCompact);
  const [newCardStatus, setNewCardStatus] = useState<CardStatus | null>(null);
  const [detailCard, setDetailCard] = useState<KanbanCard | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<PendingSwitch | null>(null);
  const [confirmClearDone, setConfirmClearDone] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [activeDragWidth, setActiveDragWidth] = useState(190);
  const [pendingFocusId, setPendingFocusId] = useState<number | null>(null);
  const [highlightCardId, setHighlightCardId] = useState<number | null>(null);
  const [seeding, setSeeding] = useState(false);
  const dragOriginRef = useRef<DragOrigin | null>(null);
  const submittingRef = useRef(false);
  const loadSeqRef = useRef(0);
  const reloadTimerRef = useRef<number | null>(null);
  const filterBoxRef = useRef<HTMLDivElement>(null);
  const viewBoxRef = useRef<HTMLDivElement>(null);
  const suppressClickUntilRef = useRef(0);
  const lastFocusNonceRef = useRef(0);

  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const compactRef = useRef(compact);
  compactRef.current = compact;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const setLocalColumns = useCallback((updater: (previous: BoardColumns) => BoardColumns) => {
    const next = updater(columnsRef.current);
    columnsRef.current = next;
    setColumnsState(next);
  }, []);

  const loadBoard = useCallback(
    async (options?: { silent?: boolean }) => {
      const sequence = ++loadSeqRef.current;
      if (!options?.silent) setLoading(true);
      try {
        const data = await api.boardList(toBoardFilter(filtersRef.current));
        if (sequence !== loadSeqRef.current) return;
        setLocalColumns(() => groupBoard(data));
        setLoadError(null);
      } catch (error) {
        if (sequence !== loadSeqRef.current) return;
        const message = error instanceof Error ? error.message : "读取看板失败";
        setLoadError(message);
        if (!options?.silent) toast(message, "error");
      } finally {
        if (sequence === loadSeqRef.current) {
          setLoading(false);
          setLoadedOnce(true);
        }
      }
    },
    [setLocalColumns],
  );

  useEffect(() => {
    void loadBoard();
  }, [filters, loadBoard]);

  // 其它窗口/引擎改变了数据时刷新（自己发起的变更不重复刷新）
  useEffect(() => {
    let disposed = false;
    let unlisten: UnlistenFn | null = null;
    const setup = async () => {
      unlisten = await onEvent(EVENTS.boardChanged, () => {
        if (disposed || submittingRef.current) return;
        if (reloadTimerRef.current != null) window.clearTimeout(reloadTimerRef.current);
        reloadTimerRef.current = window.setTimeout(() => {
          reloadTimerRef.current = null;
          if (!submittingRef.current) void loadBoard({ silent: true });
        }, 180);
      });
    };
    void setup();
    return () => {
      disposed = true;
      unlisten?.();
      if (reloadTimerRef.current != null) window.clearTimeout(reloadTimerRef.current);
    };
  }, [loadBoard]);

  useEffect(() => {
    try {
      localStorage.setItem("lulu.board.compact", compact ? "1" : "0");
    } catch {
      // ignore
    }
  }, [compact]);

  useEffect(() => {
    try {
      localStorage.setItem("lulu.board.collapsed", JSON.stringify(collapsed));
    } catch {
      // ignore
    }
  }, [collapsed]);

  useEffect(() => {
    if (highlightCardId == null) return;
    const timer = window.setTimeout(() => setHighlightCardId(null), 2800);
    return () => window.clearTimeout(timer);
  }, [highlightCardId]);

  // 从桌宠/气泡/托盘定位任务
  useEffect(() => {
    if (focusNonce === 0 || focusCardId == null) return;
    if (lastFocusNonceRef.current === focusNonce) return;
    lastFocusNonceRef.current = focusNonce;
    setPendingFocusId(focusCardId);
    setFilterOpen(false);
    setViewMenuOpen(false);
    setCollapsed({});
    if (hasActiveFilters(filtersRef.current)) {
      setFilters(EMPTY_FILTERS);
    } else {
      void loadBoard({ silent: true });
    }
  }, [focusNonce, focusCardId, loadBoard]);

  useEffect(() => {
    if (pendingFocusId == null) return;
    const found = findCard(columns, pendingFocusId);
    if (!found) return;
    if (collapsed[found.status]) {
      setCollapsed((previous) => ({ ...previous, [found.status]: false }));
      return;
    }
    const cardId = pendingFocusId;
    setHighlightCardId(cardId);
    setPendingFocusId(null);
    window.setTimeout(() => {
      document
        .getElementById(`card-${cardId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 80);
  }, [columns, pendingFocusId, collapsed]);

  // 点击筛选/视图菜单外部时关闭
  useEffect(() => {
    if (!filterOpen && !viewMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (filterOpen && filterBoxRef.current && !filterBoxRef.current.contains(target)) {
        setFilterOpen(false);
      }
      if (viewMenuOpen && viewBoxRef.current && !viewBoxRef.current.contains(target)) {
        setViewMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [filterOpen, viewMenuOpen]);

  const openCard = useCallback((card: KanbanCard) => {
    if (performance.now() < suppressClickUntilRef.current) return;
    setDetailCard(card);
  }, []);

  const toggleCollapse = useCallback((status: CardStatus) => {
    setCollapsed((previous) => ({ ...previous, [status]: !previous[status] }));
  }, []);

  const sortColumn = async (status: CardStatus) => {
    if (mutating) return;
    setMutating(true);
    try {
      await api.boardSort(status);
      toast(`「${STATUS_LABEL[status]}」已按更新时间排序`, "success");
      await loadBoard({ silent: true });
    } catch (error) {
      toast(error instanceof Error ? error.message : "排序失败", "error");
    } finally {
      setMutating(false);
    }
  };

  const clearDone = async () => {
    if (mutating) return;
    setMutating(true);
    try {
      const count = await api.boardClearDone();
      toast(`已清空 ${count} 项已完成任务`, "success");
      setConfirmClearDone(false);
      await loadBoard({ silent: true });
    } catch (error) {
      toast(error instanceof Error ? error.message : "清空失败", "error");
    } finally {
      setMutating(false);
    }
  };

  const commitMove = async (
    cardId: number,
    toStatus: CardStatus,
    toIndex: number,
    title: string,
  ) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setMutating(true);
    try {
      const result = await api.boardMove({
        id: cardId,
        toStatus,
        toIndex,
        startTimer: toStatus === "doing",
        switchRunning: false,
      });
      useBoardStore.getState().setTimer(result.timer);
      if (result.conflict) {
        setPendingSwitch({
          cardId,
          toStatus,
          toIndex,
          title,
          conflict: result.conflict,
        });
        return;
      }
      await loadBoard({ silent: true });
      if (toStatus === "doing" && result.started) {
        toast(`已开始专注 · ${title}`, "success");
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : "移动任务失败", "error");
      await loadBoard({ silent: true });
    } finally {
      submittingRef.current = false;
      setMutating(false);
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    const id = String(event.active.id);
    const cardId = cardIdFromDnd(id);
    const info = cardId != null ? findCard(columnsRef.current, cardId) : null;
    dragOriginRef.current = info ? { status: info.status, index: info.index } : null;
    setActiveDragId(id);
    setActiveDragWidth(event.active.rect.current.initial?.width ?? 190);
    setFilterOpen(false);
    setViewMenuOpen(false);
  };

  const handleDragOver = (event: DragOverEvent) => {
    if (!event.over) return;
    const activeId = String(event.active.id);
    const overId = String(event.over.id);
    const activeCardId = cardIdFromDnd(activeId);
    if (activeCardId == null) return;
    setLocalColumns((previous) => {
      const activeInfo = findCard(previous, activeCardId);
      if (!activeInfo) return previous;
      let targetStatus: CardStatus | null = null;
      let targetIndex = 0;
      const columnStatus = statusFromColumnDnd(overId);
      if (columnStatus) {
        targetStatus = columnStatus;
        targetIndex = previous[columnStatus].length;
      } else {
        const overCardId = cardIdFromDnd(overId);
        if (overCardId == null) return previous;
        const overInfo = findCard(previous, overCardId);
        if (!overInfo) return previous;
        targetStatus = overInfo.status;
        targetIndex = overInfo.index;
      }
      if (targetStatus === activeInfo.status) return previous;
      return moveCardLocal(previous, activeCardId, targetStatus, targetIndex);
    });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragId(null);
    suppressClickUntilRef.current = performance.now() + 240;
    const original = dragOriginRef.current;
    dragOriginRef.current = null;
    if (!event.over || !original) {
      void loadBoard({ silent: true });
      return;
    }
    const activeId = String(event.active.id);
    const overId = String(event.over.id);
    const activeCardId = cardIdFromDnd(activeId);
    if (activeCardId == null) return;
    const activeNow = findCard(columnsRef.current, activeCardId);
    if (!activeNow) return;

    let targetStatus: CardStatus | null = null;
    let targetIndex = 0;
    const columnStatus = statusFromColumnDnd(overId);
    if (columnStatus) {
      targetStatus = columnStatus;
      targetIndex = columnsRef.current[columnStatus].length;
    } else {
      const overCardId = cardIdFromDnd(overId);
      if (overCardId == null) return;
      const overInfo = findCard(columnsRef.current, overCardId);
      if (!overInfo) return;
      targetStatus = overInfo.status;
      targetIndex = overInfo.index;
    }

    let finalColumns = columnsRef.current;
    if (targetStatus !== activeNow.status) {
      finalColumns = moveCardLocal(columnsRef.current, activeCardId, targetStatus, targetIndex);
    } else if (original.status === activeNow.status) {
      // 同一列内排序：落在卡片上插到其位置，落在列空白处移到末尾。
      const insertIndex = columnStatus ? columnsRef.current[targetStatus].length : targetIndex;
      finalColumns = moveCardLocal(columnsRef.current, activeCardId, targetStatus, insertIndex);
    }
    setLocalColumns(() => finalColumns);
    const finalInfo = findCard(finalColumns, activeCardId);
    if (!finalInfo) return;
    if (finalInfo.status === original.status && finalInfo.index === original.index) {
      return;
    }
    void commitMove(activeCardId, finalInfo.status, finalInfo.index, finalInfo.card.title);
  };

  const handleDragCancel = (_event: DragCancelEvent) => {
    setActiveDragId(null);
    dragOriginRef.current = null;
    suppressClickUntilRef.current = performance.now() + 200;
    void loadBoard({ silent: true });
  };

  const confirmSwitch = async () => {
    if (!pendingSwitch || mutating) return;
    const pending = pendingSwitch;
    submittingRef.current = true;
    setMutating(true);
    try {
      const result = await api.boardMove({
        id: pending.cardId,
        toStatus: pending.toStatus,
        toIndex: pending.toIndex,
        startTimer: true,
        switchRunning: true,
      });
      useBoardStore.getState().setTimer(result.timer);
      setPendingSwitch(null);
      await loadBoard({ silent: true });
      toast(`已暂停「${pending.conflict.cardTitle}」，开始「${pending.title}」`, "success");
    } catch (error) {
      setPendingSwitch(null);
      toast(error instanceof Error ? error.message : "切换任务失败", "error");
      await loadBoard({ silent: true });
    } finally {
      submittingRef.current = false;
      setMutating(false);
    }
  };

  const cancelSwitch = () => {
    setPendingSwitch(null);
    void loadBoard({ silent: true });
  };

  const applyFilters = () => {
    setFilterOpen(false);
    setFilters({ ...filterDraft });
  };

  const clearFilters = () => {
    setFilterDraft(EMPTY_FILTERS);
    setFilterOpen(false);
    setFilters(EMPTY_FILTERS);
  };

  const seedDemo = async () => {
    if (seeding) return;
    setSeeding(true);
    try {
      const result = await api.seedDemo();
      toast(result.message, "success");
      await loadBoard({ silent: true });
    } catch (error) {
      toast(error instanceof Error ? error.message : "载入示例数据失败", "error");
    } finally {
      setSeeding(false);
    }
  };

  const activeDragCard = useMemo(() => {
    if (!activeDragId) return null;
    const id = cardIdFromDnd(activeDragId);
    if (id == null) return null;
    return findCard(columnsRef.current, id)?.card ?? null;
  }, [activeDragId, columns]);

  const total = totalCards(columns);
  const showOnboarding =
    loadedOnce && !loading && !loadError && total === 0 && !hasActiveFilters(filters);
  const dragDisabled = hasActiveFilters(filters) || mutating || pendingSwitch !== null || seeding;
  const count = activeFilterCount(filters);
  const filterLabel = count === 0 ? "全部任务" : filters.status !== "all" ? STATUS_LABEL[filters.status] : `已筛选 ${count} 项`;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-2 pt-3">
        <div className="relative" ref={filterBoxRef}>
          <button
            type="button"
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-extrabold transition-colors",
              count > 0
                ? "border-brand/35 bg-brand-soft text-brand-dark"
                : "border-line bg-paper text-muted hover:border-line-strong hover:text-ink",
            )}
            onClick={() => {
              setFilterDraft(filters);
              setFilterOpen((open) => !open);
              setViewMenuOpen(false);
            }}
          >
            <ListFilter size={13} strokeWidth={2.3} />
            <span>{filterLabel}</span>
            <ChevronDown size={12} />
          </button>
          {filterOpen && (
            <div className="fade-slide-up absolute left-0 top-10 z-50 w-[310px] rounded-[20px] border border-line bg-paper p-4 shadow-[0_18px_44px_rgba(76,48,22,0.2)]">
              <div className="mb-3 text-[12px] font-extrabold text-ink">筛选任务</div>
              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 text-[10px] font-extrabold tracking-wide text-faint">状态</div>
                  <div className="flex flex-wrap gap-1.5">
                    <FilterChip active={filterDraft.status === "all"} onClick={() => setFilterDraft({ ...filterDraft, status: "all" })}>
                      全部
                    </FilterChip>
                    {COLUMN_ORDER.map((status) => (
                      <FilterChip
                        key={status}
                        active={filterDraft.status === status}
                        onClick={() => setFilterDraft({ ...filterDraft, status })}
                      >
                        {STATUS_LABEL[status]}
                      </FilterChip>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mb-1.5 text-[10px] font-extrabold tracking-wide text-faint">是否计时</div>
                  <div className="flex flex-wrap gap-1.5">
                    <FilterChip active={filterDraft.timed === "all"} onClick={() => setFilterDraft({ ...filterDraft, timed: "all" })}>
                      全部
                    </FilterChip>
                    <FilterChip active={filterDraft.timed === "recorded"} onClick={() => setFilterDraft({ ...filterDraft, timed: "recorded" })}>
                      有计时记录
                    </FilterChip>
                    <FilterChip active={filterDraft.timed === "running"} onClick={() => setFilterDraft({ ...filterDraft, timed: "running" })}>
                      正在计时
                    </FilterChip>
                  </div>
                </div>
                <div>
                  <label htmlFor="filter-source" className="mb-1.5 block text-[10px] font-extrabold tracking-wide text-faint">
                    来源文档
                  </label>
                  <select
                    id="filter-source"
                    value={filterDraft.sourceDocId === "all" ? "all" : String(filterDraft.sourceDocId)}
                    onChange={(event) =>
                      setFilterDraft({
                        ...filterDraft,
                        sourceDocId: event.target.value === "all" ? "all" : Number(event.target.value),
                      })
                    }
                    className="h-9 w-full rounded-xl border border-line bg-white/80 px-2.5 text-[11.5px] font-bold text-ink outline-none focus:border-brand/50"
                  >
                    <option value="all">全部来源</option>
                    {documents.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.filename}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-[#fbf7f1] px-3 py-2">
                  <span className="text-[11px] font-bold text-ink">只看今日任务</span>
                  <input
                    type="checkbox"
                    checked={filterDraft.todayOnly}
                    onChange={(event) => setFilterDraft({ ...filterDraft, todayOnly: event.target.checked })}
                    className="h-3.5 w-3.5 accent-[#e6853f]"
                  />
                </label>
              </div>
              <div className="mt-4 flex items-center justify-between gap-2">
                <button
                  type="button"
                  className="h-8 rounded-full px-2.5 text-[11px] font-bold text-muted transition-colors hover:bg-cream hover:text-ink"
                  onClick={() => setFilterDraft(EMPTY_FILTERS)}
                >
                  重置
                </button>
                <button
                  type="button"
                  className="h-8 rounded-full bg-ink px-4 text-[11.5px] font-extrabold text-paper transition-colors hover:bg-brand-dark"
                  onClick={applyFilters}
                >
                  应用筛选
                </button>
              </div>
            </div>
          )}
        </div>

        {count > 0 && (
          <>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#f9ecdf] px-2 py-1 text-[10px] font-bold text-brand-dark">
              {count} 个筛选条件
            </span>
            <button
              type="button"
              className="inline-flex items-center gap-1 text-[10.5px] font-bold text-muted transition-colors hover:text-brand-dark"
              onClick={clearFilters}
            >
              <X size={11} />
              清除筛选
            </button>
            <span className="text-[10px] font-semibold text-faint">筛选模式下暂不支持拖拽</span>
          </>
        )}

        <div className="ml-auto flex items-center gap-2">
          <div className="relative" ref={viewBoxRef}>
            <button
              type="button"
              className="flex h-8 items-center gap-1.5 rounded-full border border-line bg-paper px-3 text-[11.5px] font-extrabold text-muted transition-colors hover:border-line-strong hover:text-ink"
              onClick={() => {
                setViewMenuOpen((open) => !open);
                setFilterOpen(false);
              }}
              title="视图与卡片密度"
            >
              <Columns3 size={13} strokeWidth={2.2} />
              <span>分栏视图</span>
              <ChevronDown size={12} />
            </button>
            {viewMenuOpen && (
              <div className="fade-slide-up absolute right-0 top-10 z-50 w-[210px] rounded-2xl border border-line bg-paper p-3 shadow-[0_14px_34px_rgba(76,48,22,0.18)]">
                <div className="text-[11px] font-extrabold text-ink">视图设置</div>
                <div className="mt-2 text-[10px] font-extrabold tracking-wide text-faint">卡片密度</div>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-xl bg-[#f4ede3] p-1">
                  {[
                    { value: false, label: "舒适" },
                    { value: true, label: "紧凑" },
                  ].map((option) => (
                    <button
                      key={option.label}
                      type="button"
                      className={cn(
                        "h-7 rounded-lg text-[11px] font-bold transition-all",
                        compact === option.value
                          ? "bg-paper text-ink shadow-[0_2px_6px_rgba(86,56,28,0.09)]"
                          : "text-muted hover:text-ink",
                      )}
                      onClick={() => setCompact(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <div className="mt-2 text-[10px] leading-relaxed text-faint">
                  紧凑模式会缩短卡片间距，并隐藏子任务进度。
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            className="flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[11.5px] font-extrabold text-paper transition-all hover:bg-brand-dark active:scale-[0.98] disabled:opacity-50"
            onClick={() => setNewCardStatus("todo")}
            disabled={mutating || seeding}
          >
            <Plus size={14} strokeWidth={2.6} />
            新建
          </button>
        </div>
      </div>

      {loadError && (
        <div className="mx-4 mb-2 flex items-center justify-between gap-3 rounded-xl border border-[#efc9c0] bg-[#fdf0ec] px-3 py-2 text-[11px] font-bold text-[#b34e3d]">
          <span>{loadError}</span>
          <button
            type="button"
            className="shrink-0 rounded-full border border-[#e4b0a6] px-2.5 py-1 text-[10.5px] hover:bg-white/60"
            onClick={() => void loadBoard()}
          >
            重试
          </button>
        </div>
      )}

      <div className="relative min-h-0 flex-1 px-4 pb-4">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <div className="flex h-full min-h-0 gap-2.5">
            {COLUMN_ORDER.map((status) => (
              <BoardColumn
                key={status}
                status={status}
                cards={columns[status]}
                activeTimer={activeTimer}
                dragDisabled={dragDisabled}
                compact={compact}
                collapsed={Boolean(collapsed[status])}
                highlightCardId={highlightCardId}
                onToggleCollapse={toggleCollapse}
                onOpenCard={openCard}
                onAddCard={setNewCardStatus}
                onClearDone={() => setConfirmClearDone(true)}
                onSort={(value) => void sortColumn(value)}
              />
            ))}
          </div>
          <DragOverlay dropAnimation={null}>
            {activeDragCard && (
              <div className="board-drag-overlay" style={{ width: activeDragWidth }}>
                <CardContent card={activeDragCard} activeTimer={activeTimer} compact={compact} />
              </div>
            )}
          </DragOverlay>
        </DndContext>

        {!loadedOnce && !loadError && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-cream/70 backdrop-blur-[1px]">
            <div className="flex items-center gap-2 rounded-full border border-line bg-paper px-4 py-2 text-[11.5px] font-bold text-muted shadow-sm">
              <LoaderCircle size={14} className="animate-spin" />
              正在整理噜噜的看板…
            </div>
          </div>
        )}

        {showOnboarding && (
          <div className="fade-slide-up absolute inset-0 z-30 flex items-center justify-center bg-cream/70 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-[410px] rounded-[26px] border border-line bg-paper px-6 pb-6 pt-5 text-center shadow-[0_22px_60px_rgba(85,55,26,0.18)]">
              <div className="mx-auto flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-[#f8e6c2] ring-4 ring-[#fbf1df]">
                <img src="/lulu-face.png" alt="" className="h-20 w-20 translate-y-3 object-cover" draggable={false} />
              </div>
              <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-sun-soft px-2 py-1 text-[9.5px] font-extrabold text-[#a2731f]">
                <Sparkles size={10} />
                欢迎来到噜噜的工作台
              </div>
              <h2 className="mt-2 text-[19px] font-extrabold tracking-tight text-ink">
                今天想先做哪一件小事？
              </h2>
              <p className="mx-auto mt-1 max-w-[320px] text-[11.5px] leading-relaxed text-muted">
                把任务拖进「进行中」，噜噜会陪你专注计时；日程到点它会冒泡提醒，晚上还会生成一份自律日报。
              </p>
              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  className="flex h-9 items-center justify-center gap-1.5 rounded-full bg-ink text-[12px] font-extrabold text-paper transition-colors hover:bg-brand-dark"
                  onClick={() => setNewCardStatus("todo")}
                >
                  <Plus size={14} />
                  新建第一个任务
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className="flex h-9 items-center justify-center gap-1.5 rounded-full border border-line text-[11.5px] font-extrabold text-muted transition-colors hover:bg-cream hover:text-ink disabled:opacity-50"
                    onClick={() => void seedDemo()}
                    disabled={seeding}
                  >
                    {seeding ? <LoaderCircle size={13} className="animate-spin" /> : <Sparkles size={13} />}
                    载入示例数据
                  </button>
                  <button
                    type="button"
                    className="flex h-9 items-center justify-center gap-1.5 rounded-full border border-line text-[11.5px] font-extrabold text-muted transition-colors hover:bg-cream hover:text-ink"
                    onClick={() => setView("import")}
                  >
                    导入日程
                  </button>
                </div>
              </div>
              <div className="mt-3 text-[9.5px] font-semibold text-faint">
                  除你主动配置的 LLM（文档解析、噜噜聊天与自动短句）外，数据只保存在本机 SQLite，不会上传到云端。
              </div>
            </div>
          </div>
        )}
      </div>

      <NewCardModal
        open={newCardStatus !== null}
        initialStatus={newCardStatus ?? "todo"}
        onClose={() => setNewCardStatus(null)}
        onCreated={({ title, scheduled }) => {
          toast(scheduled ? `已创建「${title}」并安排提醒` : `已创建「${title}」`, "success");
          void loadBoard({ silent: true });
        }}
      />

      <CardDetailModal
        card={detailCard}
        activeTimer={activeTimer}
        onClose={() => setDetailCard(null)}
        onChanged={() => {
          void loadBoard({ silent: true });
        }}
      />

      <ConfirmDialog
        open={confirmClearDone}
        title="清空所有已完成任务？"
        description="这些卡片会从看板移除，今天已经累计的有效时长与历史日报快照不会改变。此操作不可撤销。"
        confirmLabel="清空已完成"
        danger
        busy={mutating}
        onCancel={() => setConfirmClearDone(false)}
        onConfirm={() => void clearDone()}
      />

      <ConfirmDialog
        open={pendingSwitch !== null}
        title="切换专注任务？"
        description={
          pendingSwitch ? (
            <span>
              「<strong className="text-ink">{pendingSwitch.conflict.cardTitle}</strong>」正在专注中。
              <br />
              暂停它，转而开始「<strong className="text-ink">{pendingSwitch.title}</strong>」？
            </span>
          ) : null
        }
        confirmLabel="暂停并切换"
        cancelLabel="先不切换"
        busy={mutating}
        onCancel={cancelSwitch}
        onConfirm={() => void confirmSwitch()}
      />
    </div>
  );
}
