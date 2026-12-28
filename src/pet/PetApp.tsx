import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { PhysicalPosition } from "@tauri-apps/api/dpi";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { api, EVENTS, onEvent } from "@/lib/api";
import {
  emptyBubbleQueue,
  enqueueBubble,
  enqueueMany,
  removeBubble,
  type BubbleQueueState,
} from "@/lib/bubbleQueue";
import type {
  BaseMood,
  BubbleActionType,
  HitRegion,
  PetBubble,
  PetQuipKind,
  Settings,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { PetScene } from "./PetScene";
import { BubbleStack } from "./BubbleStack";
import { ParticleLayer } from "./ParticleLayer";
import { usePetStore } from "@/store/petStore";

type FrameMode = "always" | "demand" | "paused";

interface DragState {
  pointerId: number;
  down: boolean;
  startScreenX: number;
  startScreenY: number;
  origin: { x: number; y: number } | null;
  scale: number;
  dragging: boolean;
  pendingFrame: number | null;
  pendingTarget: { x: number; y: number } | null;
}

const appWindow = getCurrentWindow();

function makeQuipBubble(content: string): PetBubble {
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return {
    id: `quip-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
    kind: "quip",
    time,
    title: "噜噜说",
    body: content,
    action: null,
    actionLabel: null,
    cardId: null,
    instanceId: null,
    createdAt: now.toISOString(),
  };
}

export function PetApp() {
  const [queue, setQueue] = useState<BubbleQueueState>(emptyBubbleQueue);
  const [frameMode, setFrameMode] = useState<FrameMode>("always");
  const activeUntilRef = useRef(performance.now() + 5000);
  const bubbleLayerRef = useRef<HTMLDivElement>(null);
  const petHitRef = useRef<HTMLDivElement>(null);
  const dragging = usePetStore((state) => state.dragging);
  const cursorInside = usePetStore((state) => state.cursorInside);
  const clickTimerRef = useRef<number | null>(null);
  const lastClickRef = useRef(0);
  const settingsRef = useRef<Settings | null>(null);
  const quipPendingRef = useRef(false);
  const quipLastAtRef = useRef<Partial<Record<PetQuipKind, number>>>({});
  const dragRef = useRef<DragState>({
    pointerId: -1,
    down: false,
    startScreenX: 0,
    startScreenY: 0,
    origin: null,
    scale: 1,
    dragging: false,
    pendingFrame: null,
    pendingTarget: null,
  });

  const bumpActive = useCallback((holdMs = 5000) => {
    activeUntilRef.current = Math.max(activeUntilRef.current, performance.now() + holdMs);
    setFrameMode(() => (document.visibilityState === "hidden" ? "paused" : "always"));
  }, []);

  // ---------------------------------------------------------------
  // 帧率调度：交互时 60fps，静止 5 秒后 frameloop=demand 15fps，隐藏时暂停
  // ---------------------------------------------------------------
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "hidden") {
        setFrameMode("paused");
        return;
      }
      setFrameMode(performance.now() < activeUntilRef.current ? "always" : "demand");
    }, 250);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        setFrameMode("paused");
      } else {
        bumpActive(5000);
        setFrameMode("always");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [bumpActive]);

  const dismissBubble = useCallback((id: string) => {
    setQueue((previous) => removeBubble(previous, id));
    void api.petBubbleAck(id).catch(() => undefined);
  }, []);

  const handleBubbleAction = useCallback(
    (bubble: PetBubble, actionType: BubbleActionType) => {
      setQueue((previous) => removeBubble(previous, bubble.id));
      bumpActive(4000);
      void api
        .petBubbleAction({
          bubbleId: bubble.id,
          actionType,
          cardId: bubble.cardId,
          instanceId: bubble.instanceId,
        })
        .catch(() => undefined);
    },
    [bumpActive],
  );

  const handleBubbleCardClick = useCallback(
    (bubble: PetBubble) => {
      if (bubble.cardId != null) {
        handleBubbleAction(bubble, "open-task");
      } else if (bubble.action === "open-report" || bubble.kind === "report") {
        handleBubbleAction(bubble, "open-report");
      } else if (bubble.kind === "quip") {
        dismissBubble(bubble.id);
        void api.petOpenBoard({ view: "chat" }).catch(() => undefined);
      } else {
        dismissBubble(bubble.id);
      }
    },
    [dismissBubble, handleBubbleAction],
  );

  // LLM-generated short lines are best-effort: no config or network failure just
  // means no extra bubble, never an error dialog on the desktop.
  const requestQuip = useCallback(
    async (kind: PetQuipKind, title?: string | null) => {
      const settings = settingsRef.current;
      if (!settings || !settings.llmPetQuips) return;
      if (
        !settings.llmBaseUrl.trim() ||
        !settings.llmModel.trim() ||
        !settings.llmApiKey.trim()
      ) {
        return;
      }
      if (quipPendingRef.current) return;
      const now = performance.now();
      const cooldown = kind === "petted" ? 20_000 : 6_000;
      if (now - (quipLastAtRef.current[kind] ?? 0) < cooldown) return;
      quipLastAtRef.current = { ...quipLastAtRef.current, [kind]: now };
      quipPendingRef.current = true;
      try {
        const line = (await api.petQuip(kind, title ?? null)).trim();
        if (!line) return;
        setQueue((previous) => enqueueBubble(previous, makeQuipBubble(line)));
        bumpActive(4000);
      } catch {
        // Keep the pet quiet if the LLM endpoint is unreachable.
      } finally {
        quipPendingRef.current = false;
      }
    },
    [bumpActive],
  );

  // ---------------------------------------------------------------
  // 命中区域上报：主进程用全局光标判断是否开启交互（点击穿透）
  // ---------------------------------------------------------------
  const syncHitRegions = useCallback(() => {
    const regions: HitRegion[] = [];
    const petRect = petHitRef.current?.getBoundingClientRect();
    if (petRect) {
      regions.push({
        id: "pet",
        x: petRect.left,
        y: petRect.top,
        width: petRect.width,
        height: petRect.height,
      });
    }
    if (queue.visible.length > 0) {
      const bubbleRect = bubbleLayerRef.current?.getBoundingClientRect();
      if (bubbleRect && bubbleRect.height > 0) {
        regions.push({
          id: "bubbles",
          x: bubbleRect.left,
          y: bubbleRect.top,
          width: bubbleRect.width,
          height: bubbleRect.height,
        });
      }
    }
    void api.petUpdateHitRegions(regions).catch(() => undefined);
  }, [queue.visible.length]);

  useEffect(() => {
    syncHitRegions();
    const observer = new ResizeObserver(() => syncHitRegions());
    if (petHitRef.current) observer.observe(petHitRef.current);
    if (bubbleLayerRef.current) observer.observe(bubbleLayerRef.current);
    window.addEventListener("resize", syncHitRegions);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", syncHitRegions);
    };
  }, [syncHitRegions]);

  // ---------------------------------------------------------------
  // Tauri 事件与初始化
  // ---------------------------------------------------------------
  useEffect(() => {
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];

    const setup = async () => {
      unlisteners.push(
        await onEvent<PetBubble>(EVENTS.petBubble, (bubble) => {
          if (disposed) return;
          setQueue((previous) => enqueueBubble(previous, bubble));
          bumpActive(5000);
        }),
      );
      unlisteners.push(
        await onEvent(EVENTS.petRemind, () => {
          if (disposed) return;
          usePetStore.getState().triggerTransient("remind", 2300);
          bumpActive(2300 + 2500);
          void requestQuip("remind");
        }),
      );
      unlisteners.push(
        await onEvent<{ cardId?: number; title?: string }>(EVENTS.petCelebrate, (payload) => {
          if (disposed) return;
          usePetStore.getState().triggerTransient("celebrate", 2700);
          bumpActive(2700 + 2500);
          void requestQuip("celebrate", payload?.title ?? null);
        }),
      );
      unlisteners.push(
        await onEvent<BaseMood>(EVENTS.petMood, (mood) => {
          if (disposed) return;
          usePetStore.getState().setBaseMood(mood);
          bumpActive(5000);
        }),
      );
      unlisteners.push(
        await onEvent<{ inside: boolean; x: number; y: number }>("pet:cursor", (payload) => {
          if (disposed) return;
          usePetStore.getState().setCursor(payload.inside, payload.x, payload.y);
          if (payload.inside) bumpActive(5000);
        }),
      );
      unlisteners.push(
        await onEvent<{ muted: boolean }>(EVENTS.petMute, (payload) => {
          if (disposed) return;
          usePetStore.getState().setMuted(payload.muted);
        }),
      );
      unlisteners.push(
        await onEvent<Settings>(EVENTS.settingsChanged, (settings) => {
          if (disposed) return;
          settingsRef.current = settings;
        }),
      );

      try {
        settingsRef.current = await api.settingsGet();
      } catch {
        // Keep auto quips disabled until a settings event arrives; pet startup
        // must not depend on reading the LLM settings.
      }
      try {
        const ready = await api.petReady();
        if (disposed) return;
        usePetStore.getState().setBaseMood(ready.baseMood);
        usePetStore.getState().setMuted(ready.muted);
        setQueue((previous) => enqueueMany(previous, ready.bubbles));
        bumpActive(5000);
      } catch (error) {
        console.error("pet_ready failed", error);
      }
    };

    void setup();

    return () => {
      disposed = true;
      unlisteners.forEach((unlisten) => {
        try {
          unlisten();
        } catch {
          // ignore
        }
      });
    };
  }, [bumpActive, requestQuip]);

  // ---------------------------------------------------------------
  // 点击、双击与拖动
  // ---------------------------------------------------------------
  const endDrag = useCallback((notifyStore = true) => {
    const state = dragRef.current;
    if (state.pendingFrame != null) {
      cancelAnimationFrame(state.pendingFrame);
      state.pendingFrame = null;
    }
    const wasDragging = state.dragging;
    state.dragging = false;
    state.pendingTarget = null;
    if (wasDragging) {
      if (notifyStore) {
        usePetStore.getState().setDragging(false);
      }
      void api.petSetDragging(false).catch(() => undefined);
    }
    state.down = false;
    state.origin = null;
  }, []);

  const handlePetClick = useCallback(() => {
    const now = performance.now();
    if (now - lastClickRef.current < 310) {
      lastClickRef.current = 0;
      if (clickTimerRef.current != null) {
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
      }
      bumpActive(5000);
      void api.petOpenBoard({}).catch(() => undefined);
      return;
    }
    lastClickRef.current = now;
    if (clickTimerRef.current != null) window.clearTimeout(clickTimerRef.current);
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      usePetStore.getState().triggerTransient("petted", 1400);
      bumpActive(5000);
      void requestQuip("petted");
    }, 280);
  }, [bumpActive, requestQuip]);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      bumpActive(5000);
      const state = dragRef.current;
      state.pointerId = event.pointerId;
      state.down = true;
      state.dragging = false;
      state.origin = null;
      state.startScreenX = event.screenX;
      state.startScreenY = event.screenY;
      state.scale = window.devicePixelRatio || 1;
      event.currentTarget.setPointerCapture(event.pointerId);
      void appWindow
        .outerPosition()
        .then((position) => {
          if (dragRef.current.down && dragRef.current.pointerId === event.pointerId) {
            dragRef.current.origin = { x: position.x, y: position.y };
          }
        })
        .catch(() => undefined);
    },
    [bumpActive],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const state = dragRef.current;
      if (!state.down || state.pointerId !== event.pointerId) return;
      if (event.buttons === 0) {
        endDrag();
        return;
      }
      const dx = event.screenX - state.startScreenX;
      const dy = event.screenY - state.startScreenY;
      if (!state.dragging) {
        if (Math.hypot(dx, dy) < 4) return;
        state.dragging = true;
        usePetStore.getState().setDragging(true);
        void api.petSetDragging(true).catch(() => undefined);
        bumpActive(10000);
      }
      if (!state.origin) return;
      state.pendingTarget = {
        x: state.origin.x + dx * state.scale,
        y: state.origin.y + dy * state.scale,
      };
      if (state.pendingFrame == null) {
        state.pendingFrame = requestAnimationFrame(() => {
          const s = dragRef.current;
          s.pendingFrame = null;
          if (!s.pendingTarget) return;
          const target = s.pendingTarget;
          void appWindow
            .setPosition(new PhysicalPosition(Math.round(target.x), Math.round(target.y)))
            .catch(() => undefined);
        });
      }
    },
    [bumpActive, endDrag],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const state = dragRef.current;
      if (state.pointerId !== event.pointerId) return;
      if (state.dragging) {
        endDrag();
      } else {
        state.down = false;
        state.origin = null;
        if (event.button === 0) handlePetClick();
      }
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // ignore
      }
    },
    [endDrag, handlePetClick],
  );

  const handlePointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const state = dragRef.current;
      if (state.pointerId === event.pointerId) endDrag();
    },
    [endDrag],
  );

  useEffect(() => {
    const cancelClick = () => {
      if (clickTimerRef.current != null) {
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
      }
    };
    const onBlur = () => {
      cancelClick();
      if (dragRef.current.down) endDrag();
    };
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("blur", onBlur);
      cancelClick();
      if (dragRef.current.pendingFrame != null) {
        cancelAnimationFrame(dragRef.current.pendingFrame);
      }
    };
  }, [endDrag]);

  return (
    <div className="pet-root">
      <PetScene frameloop={frameMode} />
      <ParticleLayer />
      <div
        ref={petHitRef}
        className={cn("pet-hit-area", dragging && "is-dragging")}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onContextMenu={(event) => {
          event.preventDefault();
          void api.petContextMenu().catch(() => undefined);
        }}
        aria-label="水豚噜噜。单击摸摸头，双击打开看板，按住拖动。"
      />
      <div ref={bubbleLayerRef} className="pet-bubble-layer">
        <BubbleStack
          bubbles={queue.visible}
          onDismiss={dismissBubble}
          onAction={handleBubbleAction}
          onCardClick={handleBubbleCardClick}
        />
      </div>
      <div
        className="pet-hint"
        style={{ opacity: cursorInside && queue.visible.length === 0 && !dragging ? 1 : 0 }}
      >
        拖一拖 · 双击看板 · 右键菜单
      </div>
    </div>
  );
}
