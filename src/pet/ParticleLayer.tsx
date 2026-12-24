import { useEffect, useReducer } from "react";
import { effectivePetMood, usePetStore } from "@/store/petStore";

const HEART_STYLES = [
  { dx: -42, dy: -106, rot: -16, delay: 0, dur: 1.25, size: 18 },
  { dx: 34, dy: -116, rot: 18, delay: 80, dur: 1.3, size: 16 },
  { dx: -10, dy: -136, rot: 8, delay: 160, dur: 1.35, size: 22 },
  { dx: 54, dy: -82, rot: 22, delay: 60, dur: 1.2, size: 14 },
  { dx: -64, dy: -72, rot: -22, delay: 130, dur: 1.2, size: 15 },
  { dx: 6, dy: -92, rot: 0, delay: 210, dur: 1.22, size: 13 },
];

const CONFETTI_COLORS = ["#F4C95B", "#E6853F", "#EFA7B5", "#6F9B6D", "#9D8BC9", "#E8B58D"];
const CONFETTI = [
  { dx: -82, dy: 150, rot: 260, delay: 0, w: 7, h: 12, color: 0 },
  { dx: -55, dy: 160, rot: 420, delay: 90, w: 8, h: 8, color: 1 },
  { dx: -25, dy: 176, rot: 310, delay: 30, w: 6, h: 13, color: 2 },
  { dx: 12, dy: 166, rot: 500, delay: 140, w: 8, h: 10, color: 3 },
  { dx: 42, dy: 158, rot: 280, delay: 60, w: 7, h: 14, color: 0 },
  { dx: 73, dy: 170, rot: 380, delay: 110, w: 8, h: 8, color: 4 },
  { dx: 98, dy: 138, rot: 310, delay: 20, w: 6, h: 11, color: 2 },
  { dx: -104, dy: 128, rot: 420, delay: 70, w: 7, h: 9, color: 1 },
  { dx: 0, dy: 190, rot: 250, delay: 190, w: 9, h: 9, color: 4 },
  { dx: 56, dy: 132, rot: 510, delay: 200, w: 7, h: 12, color: 5 },
  { dx: -64, dy: 140, rot: 330, delay: 170, w: 6, h: 12, color: 0 },
  { dx: 28, dy: 146, rot: 440, delay: 230, w: 7, h: 9, color: 2 },
];

export function ParticleLayer() {
  const baseMood = usePetStore((state) => state.baseMood);
  const transient = usePetStore((state) => state.transient);
  const dragging = usePetStore((state) => state.dragging);
  const [tick, forceTick] = useReducer((value: number) => value + 1, 0);

  useEffect(() => {
    if (!transient) return;
    const delay = Math.max(0, transient.until - performance.now()) + 30;
    const timer = window.setTimeout(forceTick, delay);
    return () => window.clearTimeout(timer);
  }, [transient, tick]);

  const mood = effectivePetMood({ baseMood, transient, dragging });
  const activeTransient =
    transient && transient.until > performance.now() ? transient : null;

  if (mood === "petted") {
    return (
      <div className="pet-particle-layer" aria-hidden>
        {HEART_STYLES.map((heart, index) => (
          <span
            key={`${activeTransient?.startedAt ?? 0}-${index}`}
            className="heart"
            style={
              {
                "--dx": `${heart.dx}px`,
                "--dy": `${heart.dy}px`,
                "--rot": `${heart.rot}deg`,
                "--dur": `${heart.dur}s`,
                animationDelay: `${heart.delay}ms`,
                fontSize: `${heart.size}px`,
              } as React.CSSProperties
            }
          >
            {index % 3 === 0 ? "💛" : index % 3 === 1 ? "🧡" : "💗"}
          </span>
        ))}
      </div>
    );
  }

  if (mood === "celebrate") {
    return (
      <div className="pet-particle-layer" aria-hidden>
        {CONFETTI.map((piece, index) => (
          <span
            key={`${activeTransient?.startedAt ?? 0}-${index}`}
            className="confetti"
            style={
              {
                "--dx": `${piece.dx}px`,
                "--dy": `${piece.dy}px`,
                "--rot": `${piece.rot}deg`,
                "--delay": `${piece.delay}ms`,
                "--w": `${piece.w}px`,
                "--h": `${piece.h}px`,
                "--spark-color": CONFETTI_COLORS[piece.color],
                animationDelay: `${piece.delay}ms`,
                left: index % 2 === 0 ? "48%" : "52%",
              } as React.CSSProperties
            }
          />
        ))}
        <span
          className="sparkle"
          style={{ "--dx": "-28px", "--dy": "-86px", "--spark-color": "#F4C95B" } as React.CSSProperties}
        />
        <span
          className="sparkle"
          style={{ "--dx": "36px", "--dy": "-94px", "--spark-color": "#EFA7B5" } as React.CSSProperties}
        />
      </div>
    );
  }

  if (mood === "remind") {
    return (
      <div className="pet-particle-layer" aria-hidden>
        {[0, 1, 2, 3, 4].map((index) => (
          <span
            key={`${activeTransient?.startedAt ?? 0}-${index}`}
            className="sparkle"
            style={
              {
                "--dx": `${[ -42, 44, -18, 24, 0 ][index]}px`,
                "--dy": `${[-92, -94, -122, -118, -134][index]}px`,
                "--spark-color": index % 2 === 0 ? "#F4C95B" : "#E6853F",
                animationDelay: `${index * 80}ms`,
                top: `${[50, 51, 47, 48, 45][index]}%`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
    );
  }

  if (mood === "sleep") {
    return (
      <div className="pet-particle-layer" aria-hidden>
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className="zzz"
            style={{
              animationDelay: `${index * 760}ms`,
              right: `${64 + index * 10}px`,
              top: `${150 - index * 14}px`,
              fontSize: `${15 + index * 3}px`,
            }}
          >
            z
          </span>
        ))}
      </div>
    );
  }

  return null;
}
