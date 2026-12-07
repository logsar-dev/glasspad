import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./theme/tokens.css";
import "./theme/tints.css";
import { App } from "./app/App";
import { MENUBAR_PANEL_LABEL, MenubarPanelApp } from "./menubar";
import { getStickyNoteIdFromLabel, StickyApp } from "./sticky";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element #root not found");
}

function resolveWindowLabel(): string {
  try {
    return getCurrentWindow().label;
  } catch {
    return "main";
  }
}

const windowLabel = resolveWindowLabel();
const stickyNoteId = getStickyNoteIdFromLabel(windowLabel);

createRoot(rootElement).render(
  <StrictMode>
    {windowLabel === MENUBAR_PANEL_LABEL ? (
      <MenubarPanelApp />
    ) : stickyNoteId !== null ? (
      <StickyApp noteId={stickyNoteId} />
    ) : (
      <App />
    )}
  </StrictMode>,
);
