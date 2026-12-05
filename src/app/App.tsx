import { useCallback, useEffect, useMemo, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { detectIsMacOS } from "../components/platform";
import { TitleBar } from "../components/TitleBar";
import { Toast } from "../components/Toast";
import { MarkdownEditor } from "../editor";
import {
  EVENT_APP_WILL_QUIT,
  storeApi,
  subscribeStoreEvents,
  useNotesStore,
} from "../state";
import { matchShortcut, primaryModifierLabel } from "./shortcuts";
import { Sidebar } from "./Sidebar";
import { TabsBar, type TabDisplayItem } from "./TabsBar";
import styles from "./App.module.css";

export function App() {
  const isMacOS = detectIsMacOS();
  const modLabel = primaryModifierLabel(isMacOS);

  const notes = useNotesStore((state) => state.notes);
  const noteBodies = useNotesStore((state) => state.noteBodies);
  const filter = useNotesStore((state) => state.filter);
  const searchQuery = useNotesStore((state) => state.searchQuery);
  const openTabIds = useNotesStore((state) => state.openTabIds);
  const activeTabId = useNotesStore((state) => state.activeTabId);
  const selectedListNoteId = useNotesStore((state) => state.selectedListNoteId);
  const sidebarCollapsed = useNotesStore((state) => state.sidebarCollapsed);
  const sidebarWidth = useNotesStore((state) => state.sidebarWidth);
  const saveStatus = useNotesStore((state) => state.saveStatus);
  const deletedToast = useNotesStore((state) => state.deletedToast);
  const error = useNotesStore((state) => state.error);

  const hydrate = useNotesStore((state) => state.hydrate);
  const setFilter = useNotesStore((state) => state.setFilter);
  const setSearchQuery = useNotesStore((state) => state.setSearchQuery);
  const selectListNote = useNotesStore((state) => state.selectListNote);
  const openNoteInTab = useNotesStore((state) => state.openNoteInTab);
  const closeTab = useNotesStore((state) => state.closeTab);
  const reorderTabs = useNotesStore((state) => state.reorderTabs);
  const cycleTab = useNotesStore((state) => state.cycleTab);
  const toggleSidebar = useNotesStore((state) => state.toggleSidebar);
  const setSidebarWidth = useNotesStore((state) => state.setSidebarWidth);
  const setNoteDirty = useNotesStore((state) => state.setNoteDirty);
  const setSaveStatus = useNotesStore((state) => state.setSaveStatus);
  const createNote = useNotesStore((state) => state.createNote);
  const saveNoteBody = useNotesStore((state) => state.saveNoteBody);
  const pinNote = useNotesStore((state) => state.pinNote);
  const duplicateNote = useNotesStore((state) => state.duplicateNote);
  const deleteNote = useNotesStore((state) => state.deleteNote);
  const undoDelete = useNotesStore((state) => state.undoDelete);
  const dismissToast = useNotesStore((state) => state.dismissToast);

  const flushEditorRef = useRef<(() => Promise<void>) | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const closingRef = useRef(false);

  const flushEditor = useCallback(async () => {
    if (flushEditorRef.current) {
      await flushEditorRef.current();
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeStoreEvents();
    void hydrate();
    return unsubscribe;
  }, [hydrate]);

  // Flush any pending autosave on window close and app quit (Cmd+Q / menu Quit).
  useEffect(() => {
    let unlistenClose: (() => void) | null = null;
    let unlistenWillQuit: (() => void) | null = null;
    let disposed = false;

    const registerLifecycleGuards = async () => {
      try {
        const win = getCurrentWindow();
        const unlisten = await win.onCloseRequested(async (event) => {
          if (closingRef.current) {
            return;
          }
          event.preventDefault();
          closingRef.current = true;
          try {
            await flushEditor();
          } finally {
            await win.close();
          }
        });
        if (disposed) {
          unlisten();
        } else {
          unlistenClose = unlisten;
        }
      } catch {
        // Running outside the Tauri webview (e.g. unit test / browser preview).
      }

      try {
        const unlistenQuit = await listen(EVENT_APP_WILL_QUIT, async () => {
          try {
            await flushEditor();
          } finally {
            await storeApi.readyToQuit();
          }
        });
        if (disposed) {
          unlistenQuit();
        } else {
          unlistenWillQuit = unlistenQuit;
        }
      } catch {
        // Running outside the Tauri webview.
      }
    };

    const handleBeforeUnload = () => {
      void flushEditor();
    };

    void registerLifecycleGuards();
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      disposed = true;
      window.removeEventListener("beforeunload", handleBeforeUnload);
      if (unlistenClose) {
        unlistenClose();
      }
      if (unlistenWillQuit) {
        unlistenWillQuit();
      }
    };
  }, [flushEditor]);

  const handleOpenNote = useCallback(
    async (id: string) => {
      await flushEditor();
      await openNoteInTab(id);
    },
    [flushEditor, openNoteInTab],
  );

  const handleCloseTab = useCallback(
    async (id: string) => {
      if (activeTabId === id) {
        await flushEditor();
      }
      closeTab(id);
    },
    [activeTabId, flushEditor, closeTab],
  );

  const handleCreateNote = useCallback(async () => {
    await flushEditor();
    await createNote("");
  }, [flushEditor, createNote]);

  const handleDuplicateNote = useCallback(
    async (id: string) => {
      await flushEditor();
      await duplicateNote(id);
    },
    [flushEditor, duplicateNote],
  );

  const handleDeleteNote = useCallback(
    async (id: string) => {
      await deleteNote(id);
    },
    [deleteNote],
  );

  const handleSaveNoteBody = useCallback(
    async (id: string, body: string) => {
      await saveNoteBody(id, body);
    },
    [saveNoteBody],
  );

  // Global keyboard shortcuts (Cmd on macOS, Ctrl on Windows).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const activeElement = document.activeElement as HTMLElement | null;
      const isSidebarListFocused =
        activeElement?.dataset.sidebarList === "true";

      const action = matchShortcut(event, isMacOS, isSidebarListFocused);
      if (action === null) {
        return;
      }

      event.preventDefault();

      switch (action) {
        case "new-note": {
          void handleCreateNote();
          break;
        }
        case "close-tab": {
          const current = useNotesStore.getState().activeTabId;
          if (current !== null) {
            void handleCloseTab(current);
          }
          break;
        }
        case "focus-search": {
          if (useNotesStore.getState().sidebarCollapsed) {
            toggleSidebar();
          }
          requestAnimationFrame(() => {
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
          });
          break;
        }
        case "toggle-pin": {
          const state = useNotesStore.getState();
          const targetId = state.activeTabId ?? state.selectedListNoteId;
          if (targetId !== null) {
            const existing =
              state.notes.find((n) => n.id === targetId) ??
              state.noteBodies[targetId];
            if (existing) {
              void pinNote(targetId, !existing.pinned);
            }
          }
          break;
        }
        case "toggle-sidebar": {
          toggleSidebar();
          break;
        }
        case "next-tab": {
          void (async () => {
            await flushEditor();
            await cycleTab(1);
          })();
          break;
        }
        case "prev-tab": {
          void (async () => {
            await flushEditor();
            await cycleTab(-1);
          })();
          break;
        }
        case "delete-selected-note": {
          const targetId = useNotesStore.getState().selectedListNoteId;
          if (targetId !== null) {
            void handleDeleteNote(targetId);
          }
          break;
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    isMacOS,
    handleCreateNote,
    handleCloseTab,
    handleDeleteNote,
    toggleSidebar,
    pinNote,
    flushEditor,
    cycleTab,
  ]);

  const tabItems: TabDisplayItem[] = useMemo(() => {
    const byId = new Map(notes.map((n) => [n.id, n]));
    return openTabIds.map((id) => {
      const fromList = byId.get(id);
      const fromBody = noteBodies[id];
      return {
        id,
        title: fromList?.title ?? fromBody?.title ?? "Untitled",
        pinned: fromList?.pinned ?? fromBody?.pinned ?? false,
      };
    });
  }, [notes, noteBodies, openTabIds]);

  const activeNote = activeTabId !== null ? noteBodies[activeTabId] : undefined;
  const hasAnyNotes =
    notes.length > 0 || openTabIds.length > 0 || searchQuery.trim().length > 0;

  return (
    <div className={styles.shell}>
      <TitleBar
        saveStatus={activeTabId !== null ? saveStatus : "idle"}
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={toggleSidebar}
        onBeforeClose={flushEditor}
      />

      {error !== null && (
        <div className={styles.errorBanner} role="alert">
          {error}
        </div>
      )}

      <div className={styles.workspace}>
        {!sidebarCollapsed && (
          <Sidebar
            notes={notes}
            filter={filter}
            searchQuery={searchQuery}
            activeTabId={activeTabId}
            selectedListNoteId={selectedListNoteId}
            width={sidebarWidth}
            isMacOS={isMacOS}
            searchInputRef={searchInputRef}
            onFilterChange={(nextFilter) => {
              void setFilter(nextFilter);
            }}
            onSearchChange={(nextQuery) => {
              void setSearchQuery(nextQuery);
            }}
            onCreateNote={() => {
              void handleCreateNote();
            }}
            onOpenNote={(id) => {
              void handleOpenNote(id);
            }}
            onSelectListNote={selectListNote}
            onPinNote={(id, pinned) => {
              void pinNote(id, pinned);
            }}
            onDuplicateNote={(id) => {
              void handleDuplicateNote(id);
            }}
            onDeleteNote={(id) => {
              void handleDeleteNote(id);
            }}
            onResizeWidth={setSidebarWidth}
          />
        )}

        <main className={styles.editorArea}>
          <TabsBar
            tabs={tabItems}
            activeTabId={activeTabId}
            onSelectTab={(id) => {
              void handleOpenNote(id);
            }}
            onCloseTab={(id) => {
              void handleCloseTab(id);
            }}
            onReorderTabs={reorderTabs}
          />

          {activeTabId === null ? (
            <div className={styles.emptyState}>
              {!hasAnyNotes && filter === "all" ? (
                <>
                  <h2 className={styles.emptyHeading}>No notes yet</h2>
                  <p className={styles.emptyCopy}>
                    Press {modLabel}+N to start
                  </p>
                  <button
                    type="button"
                    className={styles.primaryButton}
                    onClick={() => {
                      void handleCreateNote();
                    }}
                  >
                    New note
                  </button>
                </>
              ) : (
                <>
                  <h2 className={styles.emptyHeading}>No tabs open</h2>
                  <p className={styles.emptyCopy}>
                    Select a note from the sidebar or press {modLabel}+N for a
                    new note.
                  </p>
                  <button
                    type="button"
                    className={styles.primaryButton}
                    onClick={() => {
                      void handleCreateNote();
                    }}
                  >
                    New note
                  </button>
                </>
              )}
            </div>
          ) : activeNote === undefined ? (
            <div className={styles.emptyState}>
              <p className={styles.emptyCopy}>Loading note...</p>
            </div>
          ) : (
            <MarkdownEditor
              key={activeNote.id}
              noteId={activeNote.id}
              body={activeNote.body}
              onDirtyChange={setNoteDirty}
              onSaveStatusChange={setSaveStatus}
              onSave={handleSaveNoteBody}
              flushRef={flushEditorRef}
            />
          )}
        </main>
      </div>

      {deletedToast !== null && (
        <Toast
          key={deletedToast.noteId}
          message="Note deleted"
          actionLabel="Undo"
          onAction={() => {
            void undoDelete();
          }}
          onDismiss={dismissToast}
        />
      )}
    </div>
  );
}
