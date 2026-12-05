import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyIncomingBody,
  applyNoteChanged,
  applyNoteDeleted,
  applyWorkspaceEntry,
  closeTab,
  cycleTab,
  matchesFilter,
  noteToListItem,
  openTab,
  reconcileTabs,
  reorderTabs,
  useNotesStore,
  useWorkspaceStore,
  type Note,
  type NoteListItem,
} from "../src/state";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

import { invoke } from "@tauri-apps/api/core";

const mockInvoke = vi.mocked(invoke);

function makeNote(overrides: Partial<Note> & { id: string }): Note {
  return {
    title: "Untitled",
    body: "",
    pinned: false,
    has_tasks: false,
    created_at: 1000,
    updated_at: 1000,
    deleted_at: null,
    ...overrides,
  };
}

function makeListItem(
  overrides: Partial<NoteListItem> & { id: string },
): NoteListItem {
  return {
    title: "Untitled",
    preview: "",
    pinned: false,
    has_tasks: false,
    created_at: 1000,
    updated_at: 1000,
    ...overrides,
  };
}

describe("notes store reducers and filter logic", () => {
  it("evaluates all, pinned, and tasks filters", () => {
    const plain = makeListItem({ id: "1" });
    const pinned = makeListItem({ id: "2", pinned: true });
    const tasks = makeListItem({ id: "3", has_tasks: true });

    expect(matchesFilter(plain, "all")).toBe(true);
    expect(matchesFilter(plain, "pinned")).toBe(false);
    expect(matchesFilter(plain, "tasks")).toBe(false);

    expect(matchesFilter(pinned, "pinned")).toBe(true);
    expect(matchesFilter(pinned, "tasks")).toBe(false);

    expect(matchesFilter(tasks, "tasks")).toBe(true);
    expect(matchesFilter(tasks, "pinned")).toBe(false);
  });

  it("inserts, updates, and sorts lightweight list items on note:changed", () => {
    const older = makeListItem({ id: "a", title: "Older", updated_at: 100 });
    const newer = makeNote({
      id: "b",
      title: "Newer",
      body: "# Newer\nPreview line",
      updated_at: 200,
    });

    const withBoth = applyNoteChanged([older], "b", newer, "all");
    expect(withBoth.map((n) => n.id)).toEqual(["b", "a"]);
    expect(withBoth[0]?.preview).toBe("Preview line");

    const pinnedOlder = makeNote({
      id: "a",
      title: "Older pinned",
      pinned: true,
      updated_at: 150,
    });
    const afterPin = applyNoteChanged(withBoth, "a", pinnedOlder, "all");
    expect(afterPin.map((n) => n.id)).toEqual(["a", "b"]);
  });

  it("drops notes that no longer match active filter or are soft-deleted", () => {
    const pinned = makeListItem({ id: "a", pinned: true });
    const unpinned = makeNote({ id: "a", pinned: false });

    expect(applyNoteChanged([pinned], "a", unpinned, "pinned")).toEqual([]);
    expect(
      applyNoteChanged(
        [pinned],
        "a",
        makeNote({ id: "a", pinned: true, deleted_at: 999 }),
        "all",
      ),
    ).toEqual([]);
    expect(applyNoteChanged([pinned], "a", null, "all")).toEqual([]);
  });

  it("preserves unsaved editor body when incoming note:changed arrives for a dirty note", () => {
    const localNote = makeNote({ id: "n1", body: "Local version" });
    const remoteNote = makeNote({ id: "n1", body: "Remote version" });

    // Dirty note keeps its cached body untouched so editor typing is never overwritten.
    const whileDirty = applyIncomingBody(
      { n1: localNote },
      { n1: true },
      "n1",
      remoteNote,
    );
    expect(whileDirty.n1?.body).toBe("Local version");

    // Clean note accepts remote update.
    const whileClean = applyIncomingBody(
      { n1: localNote },
      {},
      "n1",
      remoteNote,
    );
    expect(whileClean.n1?.body).toBe("Remote version");
  });

  it("removes note from list on note:deleted", () => {
    const first = makeListItem({ id: "a", updated_at: 200 });
    const second = makeListItem({ id: "b", updated_at: 100 });

    const remaining = applyNoteDeleted([first, second], "a");
    expect(remaining.map((n) => n.id)).toEqual(["b"]);
  });
});

describe("tab open, close, reorder, and cycle reducers", () => {
  it("opens new tabs and focuses existing tabs without duplicating", () => {
    const first = openTab([], "a");
    expect(first).toEqual({ openTabIds: ["a"], activeTabId: "a" });

    const second = openTab(first.openTabIds, "b");
    expect(second).toEqual({ openTabIds: ["a", "b"], activeTabId: "b" });

    const refocused = openTab(second.openTabIds, "a");
    expect(refocused).toEqual({ openTabIds: ["a", "b"], activeTabId: "a" });
  });

  it("closes tabs and selects neighbor when closing the active tab", () => {
    expect(closeTab(["a", "b", "c"], "b", "b")).toEqual({
      openTabIds: ["a", "c"],
      activeTabId: "c",
    });

    expect(closeTab(["a", "b"], "b", "b")).toEqual({
      openTabIds: ["a"],
      activeTabId: "a",
    });

    expect(closeTab(["a", "b"], "a", "b")).toEqual({
      openTabIds: ["a"],
      activeTabId: "a",
    });

    expect(closeTab(["a"], "a", "a")).toEqual({
      openTabIds: [],
      activeTabId: null,
    });
  });

  it("reorders tabs and ignores out-of-bounds indices", () => {
    expect(reorderTabs(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(reorderTabs(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(reorderTabs(["a", "b", "c"], -1, 1)).toEqual(["a", "b", "c"]);
    expect(reorderTabs(["a", "b", "c"], 0, 5)).toEqual(["a", "b", "c"]);
  });

  it("cycles tabs with wrap-around and reconciles saved tabs against valid notes", () => {
    expect(cycleTab(["a", "b", "c"], "c", 1)).toBe("a");
    expect(cycleTab(["a", "b", "c"], "a", -1)).toBe("c");
    expect(cycleTab([], null, 1)).toBeNull();

    expect(
      reconcileTabs(
        { openTabIds: ["a", "deleted", "b", "a"], activeTabId: "deleted" },
        new Set(["a", "b"]),
      ),
    ).toEqual({ openTabIds: ["a", "b"], activeTabId: "a" });
  });
});

describe("workspace store reducers", () => {
  it("sets, updates, and clears workspace keys", () => {
    const initial = applyWorkspaceEntry({}, "theme", "dark");
    expect(initial).toEqual({ theme: "dark" });

    const updated = applyWorkspaceEntry(initial, "theme", "light");
    expect(updated).toEqual({ theme: "light" });

    const cleared = applyWorkspaceEntry(updated, "theme", null);
    expect(cleared).toEqual({});
  });
});

describe("Zustand event handlers", () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    useNotesStore.setState({
      notes: [],
      noteBodies: {},
      dirtyNoteIds: {},
      filter: "all",
      searchQuery: "",
      openTabIds: [],
      activeTabId: null,
      selectedListNoteId: null,
      sidebarCollapsed: false,
      sidebarWidth: 240,
      saveStatus: "idle",
      deletedToast: null,
      loading: false,
      error: null,
    });
    useWorkspaceStore.setState({
      values: {},
      error: null,
    });
  });

  it("updates notes list and closes open tab when note:changed and note:deleted arrive", async () => {
    const remoteNote = makeNote({
      id: "n1",
      title: "From window 2",
      body: "# From window 2\nSynced preview",
      updated_at: 500,
    });
    mockInvoke.mockResolvedValueOnce(remoteNote);

    await useNotesStore.getState().handleNoteChanged("n1");
    expect(useNotesStore.getState().notes).toEqual([
      noteToListItem(remoteNote),
    ]);
    expect(useNotesStore.getState().noteBodies.n1).toEqual(remoteNote);

    useNotesStore.setState({ openTabIds: ["n1"], activeTabId: "n1" });
    mockInvoke.mockResolvedValue(undefined);
    useNotesStore.getState().handleNoteDeleted("n1");

    expect(useNotesStore.getState().notes).toEqual([]);
    expect(useNotesStore.getState().openTabIds).toEqual([]);
    expect(useNotesStore.getState().activeTabId).toBeNull();
  });

  it("updates workspace store when workspace:changed arrives", async () => {
    mockInvoke.mockResolvedValueOnce({ opacity: 0.75 });

    await useWorkspaceStore.getState().handleWorkspaceChanged("settings");
    expect(useWorkspaceStore.getState().values).toEqual({
      settings: { opacity: 0.75 },
    });
  });
});
