import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { detectIsMacOS } from "../components/platform";
import {
  applySettingsToDocument,
  EVENT_APP_WILL_QUIT,
  EVENT_MENUBAR_PANEL_OPENED,
  EVENT_NOTE_CHANGED,
  EVENT_NOTE_DELETED,
  EVENT_NOTES_RELOADED,
  EVENT_STICKY_CHANGED,
  EVENT_WORKSPACE_CHANGED,
  storeApi,
  useSettingsStore,
  WORKSPACE_KEY_SETTINGS,
  type NoteListItem,
  type StickyTint,
  type WorkspaceEventPayload,
} from "../state";
import {
  createDebouncer,
  flattenGroupedNotes,
  formatPanelRelativeTime,
  groupNotesForPanel,
  MENUBAR_SEARCH_DEBOUNCE_MS,
  moveSelectionIndex,
  STICKY_DOT_COLORS,
} from "./menubarHelpers";
import styles from "./MenubarPanelApp.module.css";

interface RowContextMenuState {
  note: NoteListItem;
  x: number;
  y: number;
}

interface UndoDeleteState {
  noteId: string;
  title: string;
}

export function MenubarPanelApp() {
  const isMacOS = detectIsMacOS();
  const hydrateSettings = useSettingsStore((state) => state.hydrate);
  const handleSettingsChanged = useSettingsStore(
    (state) => state.handleSettingsChanged,
  );

  const [notes, setNotes] = useState<NoteListItem[]>([]);
  const [stickyTints, setStickyTints] = useState<Record<string, StickyTint>>(
    {},
  );
  const [searchDraft, setSearchDraft] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [contextMenu, setContextMenu] = useState<RowContextMenuState | null>(
    null,
  );
  const [undoDelete, setUndoDelete] = useState<UndoDeleteState | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const activeQueryRef = useRef(activeQuery);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    activeQueryRef.current = activeQuery;
  }, [activeQuery]);

  const loadNotesForQuery = useCallback(async (query: string) => {
    const trimmed = query.trim();
    try {
      const next =
        trimmed.length > 0
          ? await storeApi.searchNotes(trimmed)
          : await storeApi.listNotes("all");
      setNotes(next);
    } catch {
      // Ignore outside Tauri runtime.
    }
  }, []);

  const loadStickyTints = useCallback(async () => {
    try {
      const stickies = await storeApi.listStickies();
      const map: Record<string, StickyTint> = {};
      for (const sticky of stickies) {
        map[sticky.noteId] = sticky.tint;
      }
      setStickyTints(map);
    } catch {
      // Ignore outside Tauri runtime.
    }
  }, []);

  const searchDebouncer = useMemo(
    () =>
      createDebouncer<string>((nextQuery) => {
        setActiveQuery(nextQuery);
        void loadNotesForQuery(nextQuery);
      }, MENUBAR_SEARCH_DEBOUNCE_MS),
    [loadNotesForQuery],
  );

  useEffect(() => {
    return () => {
      searchDebouncer.cancel();
      if (undoTimerRef.current !== null) {
        clearTimeout(undoTimerRef.current);
      }
    };
  }, [searchDebouncer]);

  const grouped = useMemo(() => groupNotesForPanel(notes), [notes]);
  const flatNotes = useMemo(() => flattenGroupedNotes(grouped), [grouped]);

  // Keep selection valid whenever the note list changes.
  const effectiveSelectedIndex =
    flatNotes.length === 0
      ? -1
      : Math.min(Math.max(selectedIndex, 0), flatNotes.length - 1);

  // Scroll the keyboard-selected row into view smoothly.
  useEffect(() => {
    if (effectiveSelectedIndex < 0) {
      return;
    }
    const target = flatNotes[effectiveSelectedIndex];
    if (!target) {
      return;
    }
    const el = rowRefs.current.get(target.id);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [effectiveSelectedIndex, flatNotes]);

  const focusSearchBox = useCallback(() => {
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  }, []);

  // Keep "Follow system" theme synced with macOS/Windows dark mode changes.
  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return;
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = (event: MediaQueryListEvent) => {
      const current = useSettingsStore.getState().settings;
      if (current.theme === "system") {
        applySettingsToDocument(current, event.matches);
      }
    };
    media.addEventListener("change", handleChange);
    return () => {
      media.removeEventListener("change", handleChange);
    };
  }, []);

  // Hydrate settings, notes, sticky tints, and subscribe to live Rust events.
  useEffect(() => {
    let disposed = false;
    const unlisteners: (() => void)[] = [];

    const hydrateAll = async () => {
      await hydrateSettings();
      await Promise.all([
        loadNotesForQuery(activeQueryRef.current),
        loadStickyTints(),
      ]);
    };

    const subscribe = async () => {
      try {
        const register = async <T,>(
          eventName: string,
          handler: (payload: T) => void,
        ) => {
          const unlisten = await listen<T>(eventName, (event) => {
            if (!disposed) {
              handler(event.payload);
            }
          });
          if (disposed) {
            unlisten();
          } else {
            unlisteners.push(unlisten);
          }
        };

        await register(EVENT_MENUBAR_PANEL_OPENED, () => {
          setContextMenu(null);
          setSelectedIndex(0);
          void loadNotesForQuery(activeQueryRef.current);
          void loadStickyTints();
          focusSearchBox();
        });

        await register(EVENT_NOTE_CHANGED, () => {
          void loadNotesForQuery(activeQueryRef.current);
        });

        await register(EVENT_NOTE_DELETED, () => {
          void loadNotesForQuery(activeQueryRef.current);
          void loadStickyTints();
        });

        await register(EVENT_NOTES_RELOADED, () => {
          void loadNotesForQuery(activeQueryRef.current);
          void loadStickyTints();
        });

        await register(EVENT_STICKY_CHANGED, () => {
          void loadStickyTints();
        });

        await register<WorkspaceEventPayload>(
          EVENT_WORKSPACE_CHANGED,
          (payload) => {
            if (payload.key === WORKSPACE_KEY_SETTINGS) {
              void handleSettingsChanged();
            }
          },
        );

        await register(EVENT_APP_WILL_QUIT, () => {
          void storeApi.readyToQuit();
        });
      } catch {
        // Ignore outside Tauri runtime.
      }
    };

    void hydrateAll();
    void subscribe();

    return () => {
      disposed = true;
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, [
    hydrateSettings,
    handleSettingsChanged,
    loadNotesForQuery,
    loadStickyTints,
    focusSearchBox,
  ]);

  // Dismiss context menu on outside click.
  useEffect(() => {
    if (contextMenu === null) {
      return;
    }
    const handlePointerDown = (event: globalThis.MouseEvent) => {
      if (
        contextMenuRef.current &&
        !contextMenuRef.current.contains(event.target as Node | null)
      ) {
        setContextMenu(null);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
    };
  }, [contextMenu]);

  const handleHidePanel = useCallback(() => {
    setContextMenu(null);
    void storeApi.hideMenubarPanel().catch(() => {});
  }, []);

  const handleOpenSticky = useCallback((noteId: string) => {
    setContextMenu(null);
    void storeApi.openStickyFromMenubar(noteId).catch(() => {});
  }, []);

  const handleCreateNote = useCallback(() => {
    setContextMenu(null);
    void storeApi.createNoteFromMenubar().catch(() => {});
  }, []);

  const handleOpenInMain = useCallback((noteId: string) => {
    setContextMenu(null);
    void storeApi.openNoteInMainFromMenubar(noteId).catch(() => {});
  }, []);

  const handleTogglePin = useCallback(
    (note: NoteListItem) => {
      setContextMenu(null);
      void storeApi
        .pinNote(note.id, !note.pinned)
        .then(() => loadNotesForQuery(activeQueryRef.current))
        .catch(() => {});
    },
    [loadNotesForQuery],
  );

  const handleDeleteNote = useCallback(
    (note: NoteListItem) => {
      setContextMenu(null);
      void storeApi
        .deleteNote(note.id)
        .then(() => {
          setUndoDelete({ noteId: note.id, title: note.title || "Untitled" });
          if (undoTimerRef.current !== null) {
            clearTimeout(undoTimerRef.current);
          }
          undoTimerRef.current = setTimeout(() => {
            undoTimerRef.current = null;
            setUndoDelete(null);
          }, 8000);
          return Promise.all([
            loadNotesForQuery(activeQueryRef.current),
            loadStickyTints(),
          ]);
        })
        .catch(() => {});
    },
    [loadNotesForQuery, loadStickyTints],
  );

  const handleUndoDelete = useCallback(() => {
    if (undoDelete === null) {
      return;
    }
    const targetId = undoDelete.noteId;
    setUndoDelete(null);
    if (undoTimerRef.current !== null) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    void storeApi
      .restoreNote(targetId)
      .then(() => loadNotesForQuery(activeQueryRef.current))
      .catch(() => {});
  }, [undoDelete, loadNotesForQuery]);

  const handleSearchChange = (value: string) => {
    setSearchDraft(value);
    setSelectedIndex(0);
    if (value.trim().length === 0) {
      searchDebouncer.cancel();
      setActiveQuery("");
      void loadNotesForQuery("");
      return;
    }
    searchDebouncer.schedule(value);
  };

  const handleClearSearch = () => {
    searchDebouncer.cancel();
    setSearchDraft("");
    setActiveQuery("");
    setSelectedIndex(0);
    void loadNotesForQuery("");
    focusSearchBox();
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const primary = isMacOS ? event.metaKey : event.ctrlKey;
    const secondary = isMacOS ? event.ctrlKey : event.metaKey;

    if (
      primary &&
      !secondary &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === "n"
    ) {
      event.preventDefault();
      handleCreateNote();
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      if (contextMenu !== null) {
        setContextMenu(null);
      } else {
        handleHidePanel();
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((prev) => moveSelectionIndex(prev, 1, flatNotes.length));
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((prev) =>
        moveSelectionIndex(prev, -1, flatNotes.length),
      );
      return;
    }

    if (event.key === "Enter" && contextMenu === null) {
      const chosen =
        effectiveSelectedIndex >= 0
          ? flatNotes[effectiveSelectedIndex]
          : undefined;
      if (chosen !== undefined) {
        event.preventDefault();
        handleOpenSticky(chosen.id);
      }
    }
  };

  const handleRowContextMenu = (
    event: ReactMouseEvent<HTMLButtonElement>,
    note: NoteListItem,
    flatIndex: number,
  ) => {
    event.preventDefault();
    setSelectedIndex(flatIndex);
    // Clamp menu coordinates inside the 320x460 panel viewport.
    const menuWidth = 170;
    const menuHeight = 112;
    const clampedX = Math.max(
      8,
      Math.min(event.clientX, window.innerWidth - menuWidth - 8),
    );
    const clampedY = Math.max(
      8,
      Math.min(event.clientY, window.innerHeight - menuHeight - 8),
    );
    setContextMenu({ note, x: clampedX, y: clampedY });
  };

  const isSearching = activeQuery.trim().length > 0;
  const shortcutHint = isMacOS ? "⌘N" : "Ctrl+N";

  const renderSection = (
    label: string,
    items: readonly NoteListItem[],
    startIndex: number,
  ) => {
    if (items.length === 0) {
      return null;
    }
    return (
      <section className={styles.section} aria-label={label}>
        <div className={styles.sectionLabel}>{label}</div>
        <ul className={styles.rowList} role="listbox" aria-label={label}>
          {items.map((note, itemOffset) => {
            const index = startIndex + itemOffset;
            const isSelected = index === effectiveSelectedIndex;
            const stickyTint = stickyTints[note.id];

            return (
              <li key={note.id}>
                <button
                  ref={(el) => {
                    if (el) {
                      rowRefs.current.set(note.id, el);
                    } else {
                      rowRefs.current.delete(note.id);
                    }
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`${styles.row} ${
                    isSelected ? styles.rowSelected : ""
                  }`}
                  onMouseEnter={() => {
                    setSelectedIndex(index);
                  }}
                  onClick={() => {
                    handleOpenSticky(note.id);
                  }}
                  onContextMenu={(event) => {
                    handleRowContextMenu(event, note, index);
                  }}
                >
                  <span className={styles.rowLeft}>
                    {stickyTint !== undefined && (
                      <span
                        className={styles.stickyDot}
                        style={{
                          backgroundColor: STICKY_DOT_COLORS[stickyTint],
                        }}
                        title="Open as sticky"
                        aria-label="Open as sticky"
                      />
                    )}
                    <span className={styles.rowTitle}>
                      {note.title || "Untitled"}
                    </span>
                  </span>
                  <span className={styles.rowTime}>
                    {formatPanelRelativeTime(note.updated_at)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );
  };

  return (
    <div className={styles.shell} onKeyDown={handleKeyDown}>
      <div className={styles.searchHeader}>
        <div className={styles.searchWrap}>
          <span className={styles.searchIcon} aria-hidden="true">
            <svg width="13" height="13" viewBox="0 0 16 16">
              <circle
                cx="7"
                cy="7"
                r="4.7"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
              />
              <line
                x1="10.6"
                y1="10.6"
                x2="14"
                y2="14"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <input
            ref={searchInputRef}
            type="text"
            className={styles.searchInput}
            placeholder="Search notes..."
            aria-label="Search notes"
            value={searchDraft}
            autoFocus
            onChange={(event) => {
              handleSearchChange(event.target.value);
            }}
          />
          {searchDraft.length > 0 && (
            <button
              type="button"
              className={styles.clearButton}
              aria-label="Clear search"
              onClick={handleClearSearch}
            >
              ×
            </button>
          )}
        </div>
      </div>

      <div className={styles.listScroll}>
        {flatNotes.length === 0 ? (
          <div className={styles.emptyState}>
            {isSearching ? (
              <p className={styles.emptyText}>No matches</p>
            ) : (
              <>
                <p className={styles.emptyText}>No notes yet</p>
                <button
                  type="button"
                  className={styles.emptyNewButton}
                  onClick={handleCreateNote}
                >
                  New note
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            {renderSection("Pinned", grouped.pinned, 0)}
            {renderSection("Recent", grouped.recent, grouped.pinned.length)}
          </>
        )}
      </div>

      {undoDelete !== null && (
        <div className={styles.undoBar} role="status" aria-live="polite">
          <span>Note deleted</span>
          <div className={styles.undoActions}>
            <button
              type="button"
              className={styles.undoButton}
              onClick={handleUndoDelete}
            >
              Undo
            </button>
            <button
              type="button"
              className={styles.undoDismiss}
              aria-label="Dismiss"
              onClick={() => {
                setUndoDelete(null);
              }}
            >
              ×
            </button>
          </div>
        </div>
      )}

      <div className={styles.footer}>
        <button
          type="button"
          className={styles.newNoteButton}
          onClick={handleCreateNote}
        >
          <span className={styles.newNoteLabel}>
            <span aria-hidden="true">+</span>
            <span>New note</span>
          </span>
          <span className={styles.shortcutHint}>{shortcutHint}</span>
        </button>
      </div>

      {contextMenu !== null && (
        <div
          ref={contextMenuRef}
          className={styles.contextMenu}
          role="menu"
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
        >
          <button
            type="button"
            role="menuitem"
            className={styles.contextMenuItem}
            onClick={() => {
              handleTogglePin(contextMenu.note);
            }}
          >
            {contextMenu.note.pinned ? "Unpin" : "Pin"}
          </button>
          <button
            type="button"
            role="menuitem"
            className={styles.contextMenuItem}
            onClick={() => {
              handleOpenInMain(contextMenu.note.id);
            }}
          >
            Open in main window
          </button>
          <div className={styles.contextMenuDivider} role="separator" />
          <button
            type="button"
            role="menuitem"
            className={`${styles.contextMenuItem} ${styles.contextMenuDanger}`}
            onClick={() => {
              handleDeleteNote(contextMenu.note);
            }}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}
