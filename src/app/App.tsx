import { useEffect, useState } from "react";
import { TitleBar } from "../components/TitleBar";
import {
  storeApi,
  subscribeStoreEvents,
  useNotesStore,
  type NoteFilter,
} from "../state";
import styles from "./App.module.css";

// TEMP: Phase 1 test screen
const FILTERS: readonly { value: NoteFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "pinned", label: "Pinned" },
  { value: "tasks", label: "Tasks" },
];

export function App() {
  // TEMP: Phase 1 test screen state
  const notes = useNotesStore((state) => state.notes);
  const filter = useNotesStore((state) => state.filter);
  const searchQuery = useNotesStore((state) => state.searchQuery);
  const selectedNoteId = useNotesStore((state) => state.selectedNoteId);
  const lastDeletedId = useNotesStore((state) => state.lastDeletedId);
  const error = useNotesStore((state) => state.error);

  const loadNotes = useNotesStore((state) => state.loadNotes);
  const setFilter = useNotesStore((state) => state.setFilter);
  const setSearchQuery = useNotesStore((state) => state.setSearchQuery);
  const selectNote = useNotesStore((state) => state.selectNote);
  const createNote = useNotesStore((state) => state.createNote);
  const updateNote = useNotesStore((state) => state.updateNote);
  const pinNote = useNotesStore((state) => state.pinNote);
  const duplicateNote = useNotesStore((state) => state.duplicateNote);
  const deleteNote = useNotesStore((state) => state.deleteNote);
  const restoreLastDeleted = useNotesStore((state) => state.restoreLastDeleted);

  const [windowError, setWindowError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeStoreEvents();
    void loadNotes();
    return unsubscribe;
  }, [loadNotes]);

  const selectedNote = notes.find((note) => note.id === selectedNoteId) ?? null;

  // TEMP: Phase 1 multi-window sync test action
  const handleOpenSecondWindow = async () => {
    setWindowError(null);
    try {
      await storeApi.openSecondWindow();
    } catch (err) {
      setWindowError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className={styles.shell}>
      <TitleBar />

      {/* TEMP: Phase 1 test screen */}
      <div className={styles.toolbar}>
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            void createNote("");
          }}
        >
          + New note
        </button>

        {lastDeletedId !== null && (
          <button
            type="button"
            className={`${styles.button} ${styles.undoButton}`}
            onClick={() => {
              void restoreLastDeleted();
            }}
          >
            Undo delete
          </button>
        )}

        <div className={styles.spacer} />

        <button
          type="button"
          className={styles.button}
          onClick={() => {
            void handleOpenSecondWindow();
          }}
        >
          Open second window
        </button>
      </div>

      {(error !== null || windowError !== null) && (
        <div className={styles.errorBanner} role="alert">
          {error ?? windowError}
        </div>
      )}

      <div className={styles.workspace}>
        <aside className={styles.sidebar}>
          <input
            type="search"
            className={styles.searchInput}
            placeholder="Search notes..."
            aria-label="Search notes"
            value={searchQuery}
            onChange={(event) => {
              void setSearchQuery(event.target.value);
            }}
          />

          <div className={styles.filters} role="tablist" aria-label="Filters">
            {FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={filter === item.value && searchQuery === ""}
                className={`${styles.filterButton} ${
                  filter === item.value && searchQuery === ""
                    ? styles.filterActive
                    : ""
                }`}
                onClick={() => {
                  void setFilter(item.value);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>

          <ul className={styles.noteList}>
            {notes.length === 0 ? (
              <li className={styles.emptyList}>No notes yet</li>
            ) : (
              notes.map((note) => (
                <li key={note.id}>
                  <button
                    type="button"
                    className={`${styles.noteItem} ${
                      note.id === selectedNoteId ? styles.noteItemActive : ""
                    }`}
                    onClick={() => {
                      selectNote(note.id);
                    }}
                  >
                    <span className={styles.noteTitle}>
                      {note.title || "Untitled"}
                    </span>
                    <span className={styles.noteMeta}>
                      {note.pinned ? "Pinned" : ""}
                      {note.pinned && note.has_tasks ? " · " : ""}
                      {note.has_tasks ? "Tasks" : ""}
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </aside>

        <main className={styles.editorPane}>
          {selectedNote === null ? (
            <div className={styles.emptyEditor}>
              Select a note or click &ldquo;+ New note&rdquo; to test Phase 1
              store sync.
            </div>
          ) : (
            <>
              <div className={styles.noteActions}>
                <button
                  type="button"
                  className={styles.button}
                  onClick={() => {
                    void pinNote(selectedNote.id, !selectedNote.pinned);
                  }}
                >
                  {selectedNote.pinned ? "Unpin" : "Pin"}
                </button>
                <button
                  type="button"
                  className={styles.button}
                  onClick={() => {
                    void duplicateNote(selectedNote.id);
                  }}
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  className={`${styles.button} ${styles.deleteButton}`}
                  onClick={() => {
                    void deleteNote(selectedNote.id);
                  }}
                >
                  Delete
                </button>
              </div>

              <textarea
                className={styles.textarea}
                aria-label="Note body"
                placeholder="Write Markdown here... First line becomes the title."
                value={selectedNote.body}
                onChange={(event) => {
                  void updateNote(selectedNote.id, event.target.value);
                }}
              />
            </>
          )}
        </main>
      </div>
    </div>
  );
}
