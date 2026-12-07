import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createDebouncer,
  flattenGroupedNotes,
  formatPanelRelativeTime,
  groupNotesForPanel,
  MENUBAR_SEARCH_DEBOUNCE_MS,
  moveSelectionIndex,
} from "../src/menubar";
import type { NoteListItem } from "../src/state";

function makeNote(
  id: string,
  title: string,
  updatedAt: number,
  pinned = false,
): NoteListItem {
  return {
    id,
    title,
    preview: "",
    pinned,
    has_tasks: false,
    created_at: updatedAt,
    updated_at: updatedAt,
  };
}

describe("menu bar panel helpers", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("groups notes into Pinned and Recent sections ordered newest edit first", () => {
    const notes = [
      makeNote("r-old", "Old recent", 1000, false),
      makeNote("p-old", "Old pinned", 2000, true),
      makeNote("r-new", "New recent", 5000, false),
      makeNote("p-new", "New pinned", 4000, true),
    ];

    const grouped = groupNotesForPanel(notes);
    expect(grouped.pinned.map((n) => n.id)).toEqual(["p-new", "p-old"]);
    expect(grouped.recent.map((n) => n.id)).toEqual(["r-new", "r-old"]);
    expect(flattenGroupedNotes(grouped).map((n) => n.id)).toEqual([
      "p-new",
      "p-old",
      "r-new",
      "r-old",
    ]);
  });

  it("formats compact relative timestamps for the panel rows", () => {
    const now = new Date(2026, 11, 7, 15, 30, 0).getTime(); // Dec 7, 2026 15:30 local
    expect(formatPanelRelativeTime(now - 20_000, now)).toBe("Just now");
    expect(formatPanelRelativeTime(now - 2 * 60_000, now)).toBe("2m");
    expect(formatPanelRelativeTime(now - 3 * 3_600_000, now)).toBe("3h");

    const yesterday = new Date(2026, 11, 6, 10, 0, 0).getTime();
    expect(formatPanelRelativeTime(yesterday, now)).toBe("Yesterday");

    const earlierThisYear = new Date(2026, 11, 4, 9, 0, 0).getTime();
    expect(formatPanelRelativeTime(earlierThisYear, now)).toBe("Dec 4");

    const lastYear = new Date(2025, 11, 4, 9, 0, 0).getTime();
    expect(formatPanelRelativeTime(lastYear, now)).toBe("Dec 4, 2025");
  });

  it("moves keyboard selection up and down with clean wraparound", () => {
    expect(moveSelectionIndex(0, 1, 0)).toBe(-1);
    expect(moveSelectionIndex(-1, 1, 3)).toBe(0);
    expect(moveSelectionIndex(-1, -1, 3)).toBe(2);
    expect(moveSelectionIndex(0, 1, 3)).toBe(1);
    expect(moveSelectionIndex(2, 1, 3)).toBe(0);
    expect(moveSelectionIndex(0, -1, 3)).toBe(2);
    expect(moveSelectionIndex(2, -1, 3)).toBe(1);
  });

  it("debounces search input by 150 ms and emits only the latest query", () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    const debouncer = createDebouncer<string>((q) => {
      calls.push(q);
    }, MENUBAR_SEARCH_DEBOUNCE_MS);

    debouncer.schedule("g");
    vi.advanceTimersByTime(60);
    debouncer.schedule("gl");
    vi.advanceTimersByTime(60);
    debouncer.schedule("glass");
    vi.advanceTimersByTime(149);
    expect(calls).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(calls).toEqual(["glass"]);

    // Cancelling prevents pending callback from firing.
    debouncer.schedule("ignored");
    debouncer.cancel();
    vi.advanceTimersByTime(200);
    expect(calls).toEqual(["glass"]);
  });
});
