import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from "react";
import type { NoteFilter, NoteListItem } from "../state";
import { formatRelativeTime } from "./relativeTime";
import styles from "./Sidebar.module.css";

const SEARCH_DEBOUNCE_MS = 150;

const FILTERS: readonly { value: NoteFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "pinned", label: "Pinned" },
  { value: "tasks", label: "Tasks" },
];

export interface SidebarProps {
  notes: readonly NoteListItem[];
  filter: NoteFilter;
  searchQuery: string;
  activeTabId: string | null;
  selectedListNoteId: string | null;
  width: number;
  isMacOS: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onFilterChange: (filter: NoteFilter) => void;
  onSearchChange: (query: string) => void;
  onCreateNote: () => void;
  onOpenNote: (id: string) => void;
  onSelectListNote: (id: string) => void;
  onPinNote: (id: string, pinned: boolean) => void;
  onDuplicateNote: (id: string) => void;
  onPopOutSticky: (id: string) => void;
  onExportNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onResizeWidth: (width: number) => void;
}

export function Sidebar({
  notes,
  filter,
  searchQuery,
  activeTabId,
  selectedListNoteId,
  width,
  isMacOS,
  searchInputRef,
  onFilterChange,
  onSearchChange,
  onCreateNote,
  onOpenNote,
  onSelectListNote,
  onPinNote,
  onDuplicateNote,
  onPopOutSticky,
  onExportNote,
  onDeleteNote,
  onResizeWidth,
}: SidebarProps) {
  const [searchDraft, setSearchDraft] = useState(searchQuery);
  const [menuNoteId, setMenuNoteId] = useState<string | null>(null);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (menuNoteId === null) {
      return;
    }

    const handlePointerDown = (event: globalThis.MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node | null)
      ) {
        setMenuNoteId(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuNoteId(null);
      }
    };

    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuNoteId]);

  const handleSearchInput = (nextValue: string) => {
    setSearchDraft(nextValue);
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      onSearchChange(nextValue);
    }, SEARCH_DEBOUNCE_MS);
  };

  const handleClearSearch = () => {
    setSearchDraft("");
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    onSearchChange("");
    searchInputRef.current?.focus();
  };

  const handleResizeStart = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = dragWidth ?? width;

    const handleMove = (moveEvent: globalThis.MouseEvent) => {
      const next = Math.min(
        420,
        Math.max(180, Math.round(startWidth + (moveEvent.clientX - startX))),
      );
      setDragWidth(next);
    };

    const handleUp = (upEvent: globalThis.MouseEvent) => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
      const finalWidth = Math.min(
        420,
        Math.max(180, Math.round(startWidth + (upEvent.clientX - startX))),
      );
      setDragWidth(null);
      onResizeWidth(finalWidth);
    };

    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
  };

  const effectiveWidth = dragWidth ?? width;
  const isSearching = searchQuery.trim().length > 0;
  const mod = isMacOS ? "Cmd" : "Ctrl";

  return (
    <aside
      className={styles.sidebar}
      style={{ width: `${effectiveWidth}px` }}
      aria-label="Notes sidebar"
    >
      <div className={styles.topRow}>
        <div className={styles.searchWrap}>
          <input
            ref={searchInputRef}
            type="search"
            className={styles.searchInput}
            placeholder={`Search (${mod}+F)`}
            aria-label="Search notes"
            value={searchDraft}
            onChange={(event) => {
              handleSearchInput(event.target.value);
            }}
          />
          {searchDraft.length > 0 && (
            <button
              type="button"
              className={styles.clearSearchButton}
              aria-label="Clear search"
              onClick={handleClearSearch}
            >
              ×
            </button>
          )}
        </div>

        <button
          type="button"
          className={styles.newButton}
          aria-label="New note"
          title={`New note (${mod}+N)`}
          onClick={onCreateNote}
        >
          +
        </button>
      </div>

      <div className={styles.filters} role="tablist" aria-label="Note filters">
        {FILTERS.map((item) => {
          const isActive = !isSearching && filter === item.value;
          return (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`${styles.filterButton} ${
                isActive ? styles.filterActive : ""
              }`}
              onClick={() => {
                setSearchDraft("");
                onFilterChange(item.value);
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <ul className={styles.noteList} role="listbox" aria-label="Notes">
        {notes.length === 0 ? (
          <li className={styles.emptyState}>
            {isSearching ? (
              <>
                <p className={styles.emptyTitle}>No search results</p>
                <p className={styles.emptySubtitle}>
                  Nothing matched &ldquo;{searchQuery.trim()}&rdquo;.
                </p>
                <button
                  type="button"
                  className={styles.emptyAction}
                  onClick={handleClearSearch}
                >
                  Clear search
                </button>
              </>
            ) : filter === "pinned" ? (
              <p className={styles.emptySubtitle}>No pinned notes</p>
            ) : filter === "tasks" ? (
              <p className={styles.emptySubtitle}>No notes with tasks</p>
            ) : (
              <p className={styles.emptySubtitle}>Press {mod}+N to start</p>
            )}
          </li>
        ) : (
          notes.map((note) => {
            const isOpenActive = note.id === activeTabId;
            const isListSelected = note.id === selectedListNoteId;
            const menuOpen = menuNoteId === note.id;

            return (
              <li key={note.id} className={styles.noteRowWrap}>
                <button
                  type="button"
                  role="option"
                  aria-selected={isOpenActive || isListSelected}
                  data-sidebar-list="true"
                  className={`${styles.noteRow} ${
                    isOpenActive
                      ? styles.noteRowActive
                      : isListSelected
                        ? styles.noteRowSelected
                        : ""
                  }`}
                  onFocus={() => {
                    onSelectListNote(note.id);
                  }}
                  onClick={() => {
                    onSelectListNote(note.id);
                    onOpenNote(note.id);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    onSelectListNote(note.id);
                    setMenuNoteId(note.id);
                  }}
                >
                  <div className={styles.noteRowHeader}>
                    <span className={styles.noteTitle}>
                      {note.pinned && (
                        <span
                          className={styles.pinBadge}
                          aria-label="Pinned"
                          title="Pinned"
                        >
                          ★
                        </span>
                      )}
                      {note.title || "Untitled"}
                    </span>
                    <span className={styles.noteTime}>
                      {formatRelativeTime(note.updated_at)}
                    </span>
                  </div>
                  <div className={styles.noteRowSub}>
                    <span className={styles.notePreview}>
                      {note.preview || "No additional text"}
                    </span>
                    {note.has_tasks && (
                      <span
                        className={styles.taskBadge}
                        title="Contains tasks"
                        aria-label="Contains tasks"
                      >
                        ☑
                      </span>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  className={`${styles.menuTrigger} ${
                    menuOpen ? styles.menuTriggerVisible : ""
                  }`}
                  aria-label={`Actions for ${note.title || "Untitled"}`}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelectListNote(note.id);
                    setMenuNoteId(menuOpen ? null : note.id);
                  }}
                >
                  ⋯
                </button>

                {menuOpen && (
                  <div ref={menuRef} className={styles.rowMenu} role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      onClick={() => {
                        setMenuNoteId(null);
                        onPinNote(note.id, !note.pinned);
                      }}
                    >
                      {note.pinned ? "Unpin" : "Pin"}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      onClick={() => {
                        setMenuNoteId(null);
                        onDuplicateNote(note.id);
                      }}
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      onClick={() => {
                        setMenuNoteId(null);
                        onPopOutSticky(note.id);
                      }}
                    >
                      Pop out as sticky
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      onClick={() => {
                        setMenuNoteId(null);
                        onExportNote(note.id);
                      }}
                    >
                      Export (.md)
                    </button>
                    <div className={styles.menuDivider} role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className={`${styles.menuItem} ${styles.menuItemDanger}`}
                      onClick={() => {
                        setMenuNoteId(null);
                        onDeleteNote(note.id);
                      }}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </li>
            );
          })
        )}
      </ul>

      <div
        className={styles.resizeHandle}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        onMouseDown={handleResizeStart}
      />
    </aside>
  );
}
