import { create } from "zustand";
import * as api from "./api";
import type { Note, NoteFilter } from "./types";

export function matchesFilter(note: Note, filter: NoteFilter): boolean {
  if (note.deleted_at !== null) {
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

export function sortNotes(notes: readonly Note[]): Note[] {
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
  notes: readonly Note[],
  id: string,
  updated: Note | null,
  filter: NoteFilter,
): Note[] {
  const withoutTarget = notes.filter((note) => note.id !== id);
  if (updated === null || !matchesFilter(updated, filter)) {
    return withoutTarget;
  }
  return sortNotes([...withoutTarget, updated]);
}

export function applyNoteDeleted(notes: readonly Note[], id: string): Note[] {
  return notes.filter((note) => note.id !== id);
}

export function nextSelectedIdAfterDelete(
  notesAfterDelete: readonly Note[],
  currentSelectedId: string | null,
  deletedId: string,
): string | null {
  if (currentSelectedId !== deletedId) {
    return currentSelectedId;
  }
  return notesAfterDelete[0]?.id ?? null;
}

export interface NotesState {
  notes: Note[];
  filter: NoteFilter;
  searchQuery: string;
  selectedNoteId: string | null;
  lastDeletedId: string | null;
  loading: boolean;
  error: string | null;

  loadNotes: () => Promise<void>;
  setFilter: (filter: NoteFilter) => Promise<void>;
  setSearchQuery: (query: string) => Promise<void>;
  selectNote: (id: string | null) => void;
  createNote: (body?: string) => Promise<Note | null>;
  updateNote: (id: string, body: string) => Promise<Note | null>;
  pinNote: (id: string, pinned: boolean) => Promise<Note | null>;
  duplicateNote: (id: string) => Promise<Note | null>;
  deleteNote: (id: string) => Promise<void>;
  restoreNote: (id: string) => Promise<Note | null>;
  restoreLastDeleted: () => Promise<Note | null>;
  handleNoteChanged: (id: string) => Promise<void>;
  handleNoteDeleted: (id: string) => void;
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Tracks the newest in-flight update_note sequence per note ID so rapid typing
// does not overwrite newer keystrokes with stale IPC echoes.
const inFlightUpdateSeq = new Map<string, number>();
let nextUpdateSeq = 0;

export const useNotesStore = create<NotesState>((set, get) => ({
  notes: [],
  filter: "all",
  searchQuery: "",
  selectedNoteId: null,
  lastDeletedId: null,
  loading: false,
  error: null,

  loadNotes: async () => {
    set({ loading: true, error: null });
    try {
      const { filter, searchQuery, selectedNoteId } = get();
      const trimmed = searchQuery.trim();
      const notes =
        trimmed.length > 0
          ? await api.searchNotes(trimmed)
          : await api.listNotes(filter);
      const nextSelected =
        selectedNoteId !== null && notes.some((n) => n.id === selectedNoteId)
          ? selectedNoteId
          : (notes[0]?.id ?? null);
      set({ notes, selectedNoteId: nextSelected, loading: false });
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

  selectNote: (id) => {
    set({ selectedNoteId: id });
  },

  createNote: async (body) => {
    set({ error: null });
    try {
      const note = await api.createNote(body);
      set((state) => ({
        notes:
          state.searchQuery.trim().length > 0
            ? state.notes
            : applyNoteChanged(state.notes, note.id, note, state.filter),
        selectedNoteId: note.id,
      }));
      return note;
    } catch (error) {
      set({ error: toErrorMessage(error) });
      return null;
    }
  },

  updateNote: async (id, body) => {
    const seq = ++nextUpdateSeq;
    inFlightUpdateSeq.set(id, seq);

    set((state) => ({
      error: null,
      notes: state.notes.map((n) => (n.id === id ? { ...n, body } : n)),
    }));

    try {
      const updated = await api.updateNote(id, body);
      if (inFlightUpdateSeq.get(id) === seq) {
        inFlightUpdateSeq.delete(id);
        set((state) => ({
          notes:
            state.searchQuery.trim().length > 0
              ? state.notes.map((n) => (n.id === id ? updated : n))
              : applyNoteChanged(state.notes, id, updated, state.filter),
        }));
      }
      return updated;
    } catch (error) {
      if (inFlightUpdateSeq.get(id) === seq) {
        inFlightUpdateSeq.delete(id);
      }
      set({ error: toErrorMessage(error) });
      void get().loadNotes();
      return null;
    }
  },

  pinNote: async (id, pinned) => {
    set({ error: null });
    try {
      const updated = await api.pinNote(id, pinned);
      set((state) => ({
        notes: applyNoteChanged(state.notes, id, updated, state.filter),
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
      set((state) => ({
        notes: applyNoteChanged(state.notes, copy.id, copy, state.filter),
        selectedNoteId: copy.id,
      }));
      return copy;
    } catch (error) {
      set({ error: toErrorMessage(error) });
      return null;
    }
  },

  deleteNote: async (id) => {
    set({ error: null });
    try {
      await api.deleteNote(id);
      set((state) => {
        const nextNotes = applyNoteDeleted(state.notes, id);
        return {
          notes: nextNotes,
          selectedNoteId: nextSelectedIdAfterDelete(
            nextNotes,
            state.selectedNoteId,
            id,
          ),
          lastDeletedId: id,
        };
      });
    } catch (error) {
      set({ error: toErrorMessage(error) });
    }
  },

  restoreNote: async (id) => {
    set({ error: null });
    try {
      const restored = await api.restoreNote(id);
      set((state) => ({
        notes: applyNoteChanged(
          state.notes,
          restored.id,
          restored,
          state.filter,
        ),
        selectedNoteId: restored.id,
        lastDeletedId: state.lastDeletedId === id ? null : state.lastDeletedId,
      }));
      return restored;
    } catch (error) {
      set({ error: toErrorMessage(error) });
      return null;
    }
  },

  restoreLastDeleted: async () => {
    const id = get().lastDeletedId;
    if (id === null) {
      return null;
    }
    return get().restoreNote(id);
  },

  handleNoteChanged: async (id) => {
    if (inFlightUpdateSeq.has(id)) {
      return;
    }
    const { searchQuery, filter } = get();
    if (searchQuery.trim().length > 0) {
      await get().loadNotes();
      return;
    }
    try {
      const updated = await api.getNote(id);
      set((state) => {
        const nextNotes = applyNoteChanged(state.notes, id, updated, filter);
        const nextSelected = state.selectedNoteId ?? nextNotes[0]?.id ?? null;
        return { notes: nextNotes, selectedNoteId: nextSelected };
      });
    } catch (error) {
      set({ error: toErrorMessage(error) });
    }
  },

  handleNoteDeleted: (id) => {
    set((state) => {
      const nextNotes = applyNoteDeleted(state.notes, id);
      return {
        notes: nextNotes,
        selectedNoteId: nextSelectedIdAfterDelete(
          nextNotes,
          state.selectedNoteId,
          id,
        ),
      };
    });
  },
}));
