export type ShortcutAction =
  | "new-note"
  | "close-tab"
  | "focus-search"
  | "toggle-pin"
  | "toggle-sidebar"
  | "toggle-float"
  | "pop-out-sticky"
  | "open-settings"
  | "next-tab"
  | "prev-tab"
  | "delete-selected-note";

export interface ShortcutKeyEvent {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * Matches global app keyboard shortcuts using Cmd on macOS and Ctrl on Windows/Linux,
 * plus Ctrl+Tab / Ctrl+Shift+Tab on every OS.
 */
export function matchShortcut(
  event: ShortcutKeyEvent,
  isMacOS: boolean,
  isSidebarListFocused = false,
): ShortcutAction | null {
  const primary = isMacOS ? event.metaKey : event.ctrlKey;
  const secondary = isMacOS ? event.ctrlKey : event.metaKey;
  const key = event.key.toLowerCase();

  // Ctrl+Tab / Ctrl+Shift+Tab switches tabs on both macOS and Windows.
  if (event.ctrlKey && !event.metaKey && !event.altKey && key === "tab") {
    return event.shiftKey ? "prev-tab" : "next-tab";
  }

  if (primary && !secondary && !event.altKey) {
    if (!event.shiftKey && key === "n") {
      return "new-note";
    }
    if (!event.shiftKey && key === "w") {
      return "close-tab";
    }
    if (!event.shiftKey && key === "f") {
      return "focus-search";
    }
    if (!event.shiftKey && event.key === "\\") {
      return "toggle-sidebar";
    }
    if (!event.shiftKey && event.key === ",") {
      return "open-settings";
    }
    if (event.shiftKey && key === "p") {
      return "toggle-pin";
    }
    if (event.shiftKey && key === "f") {
      return "toggle-float";
    }
    if (event.shiftKey && key === "s") {
      return "pop-out-sticky";
    }
  }

  if (
    isSidebarListFocused &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey &&
    event.key === "Backspace"
  ) {
    return "delete-selected-note";
  }

  return null;
}

export function primaryModifierLabel(isMacOS: boolean): string {
  return isMacOS ? "Cmd" : "Ctrl";
}
