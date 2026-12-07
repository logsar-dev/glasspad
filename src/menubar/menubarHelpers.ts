import type { NoteListItem, StickyTint } from "../state";

export const MENUBAR_PANEL_LABEL = "menubar-panel";
export const MENUBAR_SEARCH_DEBOUNCE_MS = 150;

export interface GroupedPanelNotes {
  pinned: NoteListItem[];
  recent: NoteListItem[];
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const STICKY_DOT_COLORS: Record<StickyTint, string> = {
  clear: "rgba(215, 224, 240, 0.78)",
  amber: "#f5b942",
  sage: "#65c98e",
  sky: "#66b8ff",
  rose: "#f27ea3",
};

function sortNewestFirst(a: NoteListItem, b: NoteListItem): number {
  if (b.updated_at !== a.updated_at) {
    return b.updated_at - a.updated_at;
  }
  return b.id.localeCompare(a.id);
}

/**
 * Splits notes into Pinned and Recent sections, each ordered newest edit first.
 */
export function groupNotesForPanel(
  notes: readonly NoteListItem[],
): GroupedPanelNotes {
  const pinned: NoteListItem[] = [];
  const recent: NoteListItem[] = [];

  for (const note of notes) {
    if (note.pinned) {
      pinned.push(note);
    } else {
      recent.push(note);
    }
  }

  pinned.sort(sortNewestFirst);
  recent.sort(sortNewestFirst);

  return { pinned, recent };
}

export function flattenGroupedNotes(groups: GroupedPanelNotes): NoteListItem[] {
  return [...groups.pinned, ...groups.recent];
}

/**
 * Compact relative time labels for the menu bar panel:
 * "Just now", "2m", "3h", "Yesterday", "Dec 4" (or "Dec 4, 2025" for prior years).
 */
export function formatPanelRelativeTime(
  updatedAtMs: number,
  nowMs: number = Date.now(),
): string {
  const diffMs = Math.max(0, nowMs - updatedAtMs);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) {
    return "Just now";
  }
  if (minutes < 60) {
    return `${minutes}m`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h`;
  }

  const nowDate = new Date(nowMs);
  const itemDate = new Date(updatedAtMs);

  const startOfToday = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
  ).getTime();
  const startOfItemDay = new Date(
    itemDate.getFullYear(),
    itemDate.getMonth(),
    itemDate.getDate(),
  ).getTime();
  const dayDiff = Math.round((startOfToday - startOfItemDay) / 86_400_000);

  if (dayDiff === 1) {
    return "Yesterday";
  }

  const month = SHORT_MONTHS[itemDate.getMonth()] ?? "Jan";
  const day = itemDate.getDate();
  if (itemDate.getFullYear() === nowDate.getFullYear()) {
    return `${month} ${day}`;
  }
  return `${month} ${day}, ${itemDate.getFullYear()}`;
}

/**
 * Moves the keyboard selection index up (-1) or down (+1), wrapping cleanly
 * around the list bounds. Returns -1 when the list is empty.
 */
export function moveSelectionIndex(
  currentIndex: number,
  delta: -1 | 1,
  total: number,
): number {
  if (total <= 0) {
    return -1;
  }
  if (currentIndex < 0 || currentIndex >= total) {
    return delta > 0 ? 0 : total - 1;
  }
  return (currentIndex + delta + total) % total;
}

export interface Debouncer<T> {
  schedule: (value: T) => void;
  cancel: () => void;
  flush: () => void;
}

export function createDebouncer<T>(
  callback: (value: T) => void,
  delayMs: number = MENUBAR_SEARCH_DEBOUNCE_MS,
): Debouncer<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { hasValue: boolean; value: T | undefined } = {
    hasValue: false,
    value: undefined,
  };

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    pending = { hasValue: false, value: undefined };
  };

  const flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (pending.hasValue) {
      const value = pending.value as T;
      pending = { hasValue: false, value: undefined };
      callback(value);
    }
  };

  const schedule = (value: T) => {
    if (timer !== null) {
      clearTimeout(timer);
    }
    pending = { hasValue: true, value };
    timer = setTimeout(() => {
      timer = null;
      if (pending.hasValue) {
        const next = pending.value as T;
        pending = { hasValue: false, value: undefined };
        callback(next);
      }
    }, delayMs);
  };

  return { schedule, cancel, flush };
}
