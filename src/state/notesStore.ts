import { create } from "zustand";
import * as api from "./api";
import {
  closeTab as closeTabReducer,
  cycleTab as cycleTabReducer,
  openTab as openTabReducer,
  reconcileTabs,
  reorderTabs as reorderTabsReducer,
} from "./tabsStore";
import {
  WORKSPACE_KEY_SIDEBAR,
  WORKSPACE_KEY_TABS,
  type DeletedToastState,
  type Note,
  type NoteFilter,
  type NoteListItem,
  type SaveStatus,
  type SidebarWorkspaceState,
  type TabsWorkspaceState,
} from "./types";

const DEFAULT_SIDEBAR_WIDTH = 240;
const MIN_SIDEBAR_WIDTH = 180;
const MAX_SIDEBAR_WIDTH = 420;
const MAX_PREVIEW_CHARS = 160;

export function derivePreview(body: string): string {
  const nonEmptyLines = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const secondLine = nonEmptyLines[1];
  if (!secondLine) {
    return "";
  }
  return Array.from(secondLine).slice(0, MAX_PREVIEW_CHARS).join("");
}

export function noteToListItem(note: Note): NoteListItem {
  return {
    id: note.id,
    title: note.title,
    preview: derivePreview(note.body),
    pinned: note.pinned,
    has_tasks: note.has_tasks,
    created_at: note.created_at,
    updated_at: note.updated_at,
  };
}

export function matchesFilter(
  note: Pick<NoteListItem, "pinned" | "has_tasks"> & {
    deleted_at?: number | null;
  },
  filter: NoteFilter,
): boolean {
  if (note.deleted_at !== undefined && note.deleted_at !== null) {
    return false;
  }
  if (filter === "pinned") {
    return note.pinned;
  }
  if (filter === "tasks") {
    return note.has_tasks;
  }
  return true;
}

export function sortNotes(notes: readonly NoteListItem[]): NoteListItem[] {
  return [...notes].sort((a, b) => {
    if (a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    if (a.updated_at !== b.updated_at) {
      return b.updated_at - a.updated_at;
    }
    return b.id.localeCompare(a.id);
  });
}

export function applyNoteChanged(
  notes: readonly NoteListItem[],
  id: string,
  updated: Note | null,
  filter: NoteFilter,
): NoteListItem[] {
  const withoutTarget = notes.filter((note) => note.id !== id);
  if (updated === null || !matchesFilter(updated, filter)) {
    return withoutTarget;
  }
  return sortNotes([...withoutTarget, noteToListItem(updated)]);
}

export function applyNoteDeleted(
  notes: readonly NoteListItem[],
  id: string,
): NoteListItem[] {
  return notes.filter((note) => note.id !== id);
}

export function applyIncomingBody(
  noteBodies: Readonly<Record<string, Note>>,
  dirtyNoteIds: Readonly<Record<string, boolean>>,
  id: string,
  updated: Note | null,
): Record<string, Note> {
  // Never overwrite unsaved typing in the active editor; last save wins across windows.
  if (dirtyNoteIds[id]) {
    return { ...noteBodies };
  }

  const next = { ...noteBodies };
  if (updated === null || updated.deleted_at !== null) {
    delete next[id];
  } else {
    next[id] = updated;
  }
  return next;
}

function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) {
    return DEFAULT_SIDEBAR_WIDTH;
  }
  return Math.min(
    MAX_SIDEBAR_WIDTH,
    Math.max(MIN_SIDEBAR_WIDTH, Math.round(width)),
  );
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function persistTabs(state: TabsWorkspaceState): void {
  void api.setWorkspace(WORKSPACE_KEY_TABS, state).catch(() => {
    // Workspace persistence errors are non-fatal; SQLite note data is unaffected.
  });
}

function persistSidebar(state: SidebarWorkspaceState): void {
  void api.setWorkspace(WORKSPACE_KEY_SIDEBAR, state).catch(() => {
    // Non-fatal UI preference persistence failure.
  });
}

export interface NotesState {
  notes: NoteListItem[];
  noteBodies: Record<string, Note>;
  dirtyNoteIds: Record<string, boolean>;
  filter: NoteFilter;
  searchQuery: string;
  openTabIds: string[];
  activeTabId: string | null;
  selectedListNoteId: string | null;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  saveStatus: SaveStatus;
  deletedToast: DeletedToastState | null;
  loading: boolean;
  error: string | null;

  hydrate: () => Promise<void>;
  loadNotes: () => Promise<void>;
  setFilter: (filter: NoteFilter) => Promise<void>;
  setSearchQuery: (query: string) => Promise<void>;
  selectListNote: (id: string | null) => void;

  openNoteInTab: (id: string) => Promise<void>;
  closeTab: (id: string) => void;
  reorderTabs: (fromIndex: number, toIndex: number) => void;
  cycleTab: (direction: 1 | -1) => Promise<void>;
  ensureNoteLoaded: (id: string) => Promise<Note | null>;

  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;

  setNoteDirty: (id: string, dirty: boolean) => void;
  setSaveStatus: (status: SaveStatus) => void;

  createNote: (body?: string) => Promise<Note | null>;
  saveNoteBody: (id: string, body: string) => Promise<Note | null>;
  pinNote: (id: string, pinned: boolean) => Promise<Note | null>;
  duplicateNote: (id: string) => Promise<Note | null>;
  deleteNote: (id: string) => Promise<void>;
  undoDelete: () => Promise<Note | null>;
  dismissToast: () => void;

  handleNoteChanged: (id: string) => Promise<void>;
  handleNoteDeleted: (id: string) => void;
}

export const useNotesStore = create<NotesState>((set, get) => ({
  notes: [],
  noteBodies: {},
  dirtyNoteIds: {},
  filter: "all",
  searchQuery: "",
  openTabIds: [],
  activeTabId: null,
  selectedListNoteId: null,
  sidebarCollapsed: false,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  saveStatus: "idle",
  deletedToast: null,
  loading: false,
  error: null,

  hydrate: async () => {
    set({ loading: true, error: null });
    try {
      const [notes, savedTabs, savedSidebar] = await Promise.all([
        api.listNotes("all"),
        api.getWorkspace<TabsWorkspaceState>(WORKSPACE_KEY_TABS),
        api.getWorkspace<SidebarWorkspaceState>(WORKSPACE_KEY_SIDEBAR),
      ]);

      const validIds = new Set(notes.map((n) => n.id));
      let tabs = reconcileTabs(savedTabs, validIds);

      // First launch (no saved tabs yet): open the welcome/first note automatically.
      if (savedTabs === null && notes.length > 0 && notes[0]) {
        tabs = openTabReducer([], notes[0].id);
        persistTabs(tabs);
      }

      const sidebarCollapsed = Boolean(savedSidebar?.collapsed ?? false);
      const sidebarWidth = clampSidebarWidth(
        savedSidebar?.width ?? DEFAULT_SIDEBAR_WIDTH,
      );

      set({
        notes,
        openTabIds: tabs.openTabIds,
        activeTabId: tabs.activeTabId,
        selectedListNoteId: tabs.activeTabId ?? notes[0]?.id ?? null,
        sidebarCollapsed,
        sidebarWidth,
        saveStatus: tabs.activeTabId !== null ? "saved" : "idle",
        loading: false,
      });

      if (tabs.activeTabId !== null) {
        await get().ensureNoteLoaded(tabs.activeTabId);
      }
    } catch (error) {
      set({ error: toErrorMessage(error), loading: false });
    }
  },

  loadNotes: async () => {
    set({ loading: true, error: null });
    try {
      const { filter, searchQuery } = get();
      const trimmed = searchQuery.trim();
      const notes =
        trimmed.length > 0
          ? await api.searchNotes(trimmed)
          : await api.listNotes(filter);
      set({ notes, loading: false });
    } catch (error) {
      set({ error: toErrorMessage(error), loading: false });
    }
  },

  setFilter: async (filter) => {
    set({ filter, searchQuery: "" });
    await get().loadNotes();
  },

  setSearchQuery: async (query) => {
    set({ searchQuery: query });
    await get().loadNotes();
  },

  selectListNote: (id) => {
    set({ selectedListNoteId: id });
  },

  ensureNoteLoaded: async (id) => {
    const existing = get().noteBodies[id];
    if (existing) {
      return existing;
    }
    try {
      const note = await api.getNote(id);
      if (note && note.deleted_at === null) {
        set((state) => ({
          noteBodies: { ...state.noteBodies, [id]: note },
        }));
        return note;
      }
      return null;
    } catch (error) {
      set({ error: toErrorMessage(error) });
      return null;
    }
  },

  openNoteInTab: async (id) => {
    const nextTabs = openTabReducer(get().openTabIds, id);
    set({
      openTabIds: nextTabs.openTabIds,
      activeTabId: nextTabs.activeTabId,
      selectedListNoteId: id,
      saveStatus: "saved",
    });
    persistTabs(nextTabs);
    await get().ensureNoteLoaded(id);
  },

  closeTab: (id) => {
    const { openTabIds, activeTabId } = get();
    const nextTabs = closeTabReducer(openTabIds, activeTabId, id);
    set({
      openTabIds: nextTabs.openTabIds,
      activeTabId: nextTabs.activeTabId,
      saveStatus: nextTabs.activeTabId !== null ? "saved" : "idle",
    });
    persistTabs(nextTabs);
    if (nextTabs.activeTabId !== null) {
      void get().ensureNoteLoaded(nextTabs.activeTabId);
    }
  },

  reorderTabs: (fromIndex, toIndex) => {
    const { openTabIds, activeTabId } = get();
    const nextOpenTabIds = reorderTabsReducer(openTabIds, fromIndex, toIndex);
    set({ openTabIds: nextOpenTabIds });
    persistTabs({ openTabIds: nextOpenTabIds, activeTabId });
  },

  cycleTab: async (direction) => {
    const { openTabIds, activeTabId } = get();
    const nextActive = cycleTabReducer(openTabIds, activeTabId, direction);
    if (nextActive === null || nextActive === activeTabId) {
      return;
    }
    set({
      activeTabId: nextActive,
      selectedListNoteId: nextActive,
      saveStatus: "saved",
    });
    persistTabs({ openTabIds, activeTabId: nextActive });
    await get().ensureNoteLoaded(nextActive);
  },

  toggleSidebar: () => {
    const nextCollapsed = !get().sidebarCollapsed;
    const width = get().sidebarWidth;
    set({ sidebarCollapsed: nextCollapsed });
    persistSidebar({ collapsed: nextCollapsed, width });
  },

  setSidebarWidth: (width) => {
    const clamped = clampSidebarWidth(width);
    const collapsed = get().sidebarCollapsed;
    set({ sidebarWidth: clamped });
    persistSidebar({ collapsed, width: clamped });
  },

  setNoteDirty: (id, dirty) => {
    set((state) => {
      const nextDirty = { ...state.dirtyNoteIds };
      if (dirty) {
        nextDirty[id] = true;
      } else {
        delete nextDirty[id];
      }
      return {
        dirtyNoteIds: nextDirty,
        saveStatus: dirty ? "saving" : state.saveStatus,
      };
    });
  },

  setSaveStatus: (status) => {
    set({ saveStatus: status });
  },

  createNote: async (body) => {
    set({ error: null });
    try {
      const note = await api.createNote(body);
      const nextTabs = openTabReducer(get().openTabIds, note.id);
      set((state) => ({
        notes:
          state.searchQuery.trim().length > 0
            ? state.notes
            : applyNoteChanged(state.notes, note.id, note, state.filter),
        noteBodies: { ...state.noteBodies, [note.id]: note },
        openTabIds: nextTabs.openTabIds,
        activeTabId: nextTabs.activeTabId,
        selectedListNoteId: note.id,
        saveStatus: "saved",
      }));
      persistTabs(nextTabs);
      return note;
    } catch (error) {
      set({ error: toErrorMessage(error) });
      return null;
    }
  },

  saveNoteBody: async (id, body) => {
    set({ error: null, saveStatus: "saving" });
    try {
      const updated = await api.updateNote(id, body);
      set((state) => {
        const nextDirty = { ...state.dirtyNoteIds };
        delete nextDirty[id];
        return {
          notes:
            state.searchQuery.trim().length > 0
              ? state.notes.map((n) =>
                  n.id === id ? noteToListItem(updated) : n,
                )
              : applyNoteChanged(state.notes, id, updated, state.filter),
          noteBodies: { ...state.noteBodies, [id]: updated },
          dirtyNoteIds: nextDirty,
          saveStatus: "saved",
        };
      });
      return updated;
    } catch (error) {
      set({ error: toErrorMessage(error) });
      return null;
    }
  },

  pinNote: async (id, pinned) => {
    set({ error: null });
    try {
      const updated = await api.pinNote(id, pinned);
      set((state) => ({
        notes: applyNoteChanged(state.notes, id, updated, state.filter),
        noteBodies: applyIncomingBody(
          state.noteBodies,
          state.dirtyNoteIds,
          id,
          updated,
        ),
      }));
      return updated;
    } catch (error) {
      set({ error: toErrorMessage(error) });
      return null;
    }
  },

  duplicateNote: async (id) => {
    set({ error: null });
    try {
      const copy = await api.duplicateNote(id);
      const nextTabs = openTabReducer(get().openTabIds, copy.id);
      set((state) => ({
        notes: applyNoteChanged(state.notes, copy.id, copy, state.filter),
        noteBodies: { ...state.noteBodies, [copy.id]: copy },
        openTabIds: nextTabs.openTabIds,
        activeTabId: nextTabs.activeTabId,
        selectedListNoteId: copy.id,
        saveStatus: "saved",
      }));
      persistTabs(nextTabs);
      return copy;
    } catch (error) {
      set({ error: toErrorMessage(error) });
      return null;
    }
  },

  deleteNote: async (id) => {
    set({ error: null });
    const existing = get().notes.find((n) => n.id === id);
    const title = existing?.title || "Untitled";
    try {
      await api.deleteNote(id);
      const nextTabs = closeTabReducer(get().openTabIds, get().activeTabId, id);
      set((state) => {
        const nextNotes = applyNoteDeleted(state.notes, id);
        const nextBodies = { ...state.noteBodies };
        delete nextBodies[id];
        const nextDirty = { ...state.dirtyNoteIds };
        delete nextDirty[id];
        return {
          notes: nextNotes,
          noteBodies: nextBodies,
          dirtyNoteIds: nextDirty,
          openTabIds: nextTabs.openTabIds,
          activeTabId: nextTabs.activeTabId,
          selectedListNoteId:
            state.selectedListNoteId === id
              ? (nextTabs.activeTabId ?? nextNotes[0]?.id ?? null)
              : state.selectedListNoteId,
          saveStatus: nextTabs.activeTabId !== null ? "saved" : "idle",
          deletedToast: { noteId: id, title },
        };
      });
      persistTabs(nextTabs);
      if (nextTabs.activeTabId !== null) {
        void get().ensureNoteLoaded(nextTabs.activeTabId);
      }
    } catch (error) {
      set({ error: toErrorMessage(error) });
    }
  },

  undoDelete: async () => {
    const toast = get().deletedToast;
    if (toast === null) {
      return null;
    }
    set({ error: null, deletedToast: null });
    try {
      const restored = await api.restoreNote(toast.noteId);
      const nextTabs = openTabReducer(get().openTabIds, restored.id);
      set((state) => ({
        notes: applyNoteChanged(
          state.notes,
          restored.id,
          restored,
          state.filter,
        ),
        noteBodies: { ...state.noteBodies, [restored.id]: restored },
        openTabIds: nextTabs.openTabIds,
        activeTabId: nextTabs.activeTabId,
        selectedListNoteId: restored.id,
        saveStatus: "saved",
      }));
      persistTabs(nextTabs);
      return restored;
    } catch (error) {
      set({ error: toErrorMessage(error) });
      return null;
    }
  },

  dismissToast: () => {
    set({ deletedToast: null });
  },

  handleNoteChanged: async (id) => {
    const { searchQuery, filter } = get();
    try {
      const updated = await api.getNote(id);

      set((state) => ({
        noteBodies: applyIncomingBody(
          state.noteBodies,
          state.dirtyNoteIds,
          id,
          updated,
        ),
        notes:
          searchQuery.trim().length > 0
            ? state.notes
            : applyNoteChanged(state.notes, id, updated, filter),
      }));

      if (searchQuery.trim().length > 0) {
        await get().loadNotes();
      }
    } catch (error) {
      set({ error: toErrorMessage(error) });
    }
  },

  handleNoteDeleted: (id) => {
    const nextTabs = closeTabReducer(get().openTabIds, get().activeTabId, id);
    const tabClosed = nextTabs.openTabIds.length !== get().openTabIds.length;
    set((state) => {
      const nextNotes = applyNoteDeleted(state.notes, id);
      const nextBodies = { ...state.noteBodies };
      delete nextBodies[id];
      const nextDirty = { ...state.dirtyNoteIds };
      delete nextDirty[id];
      return {
        notes: nextNotes,
        noteBodies: nextBodies,
        dirtyNoteIds: nextDirty,
        openTabIds: nextTabs.openTabIds,
        activeTabId: nextTabs.activeTabId,
        selectedListNoteId:
          state.selectedListNoteId === id
            ? (nextTabs.activeTabId ?? nextNotes[0]?.id ?? null)
            : state.selectedListNoteId,
        saveStatus: nextTabs.activeTabId !== null ? state.saveStatus : "idle",
      };
    });
    if (tabClosed) {
      persistTabs(nextTabs);
      if (nextTabs.activeTabId !== null) {
        void get().ensureNoteLoaded(nextTabs.activeTabId);
      }
    }
  },
}));
