import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyNoteChanged,
  applyNoteDeleted,
  applyWorkspaceEntry,
  nextSelectedIdAfterDelete,
  useNotesStore,
  useWorkspaceStore,
  type Note,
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

describe("notes store reducers", () => {
  it("inserts, updates, and sorts notes on note:changed", () => {
    const older = makeNote({ id: "a", title: "Older", updated_at: 100 });
    const newer = makeNote({ id: "b", title: "Newer", updated_at: 200 });

    const withBoth = applyNoteChanged([older], "b", newer, "all");
    expect(withBoth.map((n) => n.id)).toEqual(["b", "a"]);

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
    const pinned = makeNote({ id: "a", pinned: true });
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

  it("removes note and picks next selection on note:deleted", () => {
    const first = makeNote({ id: "a", updated_at: 200 });
    const second = makeNote({ id: "b", updated_at: 100 });

    const remaining = applyNoteDeleted([first, second], "a");
    expect(remaining.map((n) => n.id)).toEqual(["b"]);
    expect(nextSelectedIdAfterDelete(remaining, "a", "a")).toBe("b");
    expect(nextSelectedIdAfterDelete(remaining, "b", "a")).toBe("b");
    expect(nextSelectedIdAfterDelete([], "b", "b")).toBeNull();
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
      filter: "all",
      searchQuery: "",
      selectedNoteId: null,
      lastDeletedId: null,
      loading: false,
      error: null,
    });
    useWorkspaceStore.setState({
      values: {},
      error: null,
    });
  });

  it("updates notes store when note:changed and note:deleted arrive", async () => {
    const remoteNote = makeNote({
      id: "n1",
      title: "From window 2",
      body: "From window 2",
      updated_at: 500,
    });
    mockInvoke.mockResolvedValueOnce(remoteNote);

    await useNotesStore.getState().handleNoteChanged("n1");
    expect(useNotesStore.getState().notes).toEqual([remoteNote]);
    expect(useNotesStore.getState().selectedNoteId).toBe("n1");

    useNotesStore.getState().handleNoteDeleted("n1");
    expect(useNotesStore.getState().notes).toEqual([]);
    expect(useNotesStore.getState().selectedNoteId).toBeNull();
  });

  it("updates workspace store when workspace:changed arrives", async () => {
    mockInvoke.mockResolvedValueOnce({ opacity: 0.75 });

    await useWorkspaceStore.getState().handleWorkspaceChanged("settings");
    expect(useWorkspaceStore.getState().values).toEqual({
      settings: { opacity: 0.75 },
    });
  });
});
