import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./styles.css";
import { PetApp } from "./pet/PetApp";

const BoardApp = lazy(() =>
  import("./board/BoardApp").then((module) => ({ default: module.BoardApp })),
);

function resolveLabel(): string {
  if ("__TAURI_INTERNALS__" in window) {
    return getCurrentWindow().label;
  }
  return new URLSearchParams(window.location.search).get("window") ?? "board";
}

const label = resolveLabel();
const root = createRoot(document.getElementById("root")!);

if (label === "pet") {
  document.body.classList.add("pet-window");
  document.title = "水豚噜噜";
  root.render(<PetApp />);
} else {
  document.body.classList.add("board-window");
  root.render(
    <Suspense fallback={<div className="h-full w-full bg-cream" />}>
      <BoardApp />
    </Suspense>,
  );
}
