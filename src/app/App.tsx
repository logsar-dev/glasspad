import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { classifyDroppedPaths } from "../backdrops";
import { BackdropLayer } from "../backdrops/BackdropLayer";
import { detectIsMacOS } from "../components/platform";
import { SettingsPopover } from "../components/SettingsPopover";
import { TitleBar } from "../components/TitleBar";
import { Toast } from "../components/Toast";
import { MarkdownEditor } from "../editor";
import {
  applySettingsToDocument,
  EVENT_APP_OPEN_ABOUT,
  EVENT_APP_OPEN_NOTE,
  EVENT_APP_OPEN_SETTINGS,
  EVENT_APP_UPDATE_AVAILABLE,
  EVENT_APP_WILL_QUIT,
  EVENT_WORKSPACE_CHANGED,
  storeApi,
  subscribeStoreEvents,
  useNotesStore,
  useSettingsStore,
  WORKSPACE_KEY_MAIN_WINDOW,
  type AppInfo,
  type NoteEventPayload,
  type UpdateInfo,
  type WorkspaceEventPayload,
  type WorkspaceImportMode,
  type WorkspaceInspection,
} from "../state";
import { FloatingPane } from "./FloatingPane";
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
  const notesError = useNotesStore((state) => state.error);

  const hydrateNotes = useNotesStore((state) => state.hydrate);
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

  const settings = useSettingsStore((state) => state.settings);
  const settingsError = useSettingsStore((state) => state.error);
  const hydrateSettings = useSettingsStore((state) => state.hydrate);
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const resetSettings = useSettingsStore((state) => state.resetDefaults);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isFloating, setIsFloating] = useState(false);
  const [floatError, setFloatError] = useState<string | null>(null);
  const [backdropImageUrl, setBackdropImageUrl] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [pendingWorkspaceImport, setPendingWorkspaceImport] =
    useState<WorkspaceInspection | null>(null);
  const [infoToast, setInfoToast] = useState<string | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo | null>(
    null,
  );
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);

  const flushEditorRef = useRef<(() => Promise<void>) | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const settingsButtonRef = useRef<HTMLButtonElement | null>(null);
  const closingRef = useRef(false);

  const flushEditor = useCallback(async () => {
    if (flushEditorRef.current) {
      await flushEditorRef.current();
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeStoreEvents();
    void hydrateSettings();
    void hydrateNotes();
    void storeApi
      .getMainWindowState()
      .then((state) => {
        setIsFloating(state.floating);
      })
      .catch(() => {
        // Ignore outside Tauri runtime.
      });

    let disposed = false;
    let unlistenMainWin: (() => void) | null = null;
    let unlistenOpenNote: (() => void) | null = null;
    let unlistenOpenSettings: (() => void) | null = null;
    let unlistenOpenAbout: (() => void) | null = null;
    let unlistenUpdateAvailable: (() => void) | null = null;

    void storeApi
      .getAppInfo()
      .then((info) => {
        if (!disposed) {
          setAppInfo(info);
        }
      })
      .catch(() => {});
    void listen<WorkspaceEventPayload>(EVENT_WORKSPACE_CHANGED, (event) => {
      if (event.payload.key === WORKSPACE_KEY_MAIN_WINDOW) {
        void storeApi
          .getMainWindowState()
          .then((state) => {
            if (!disposed) {
              setIsFloating(state.floating);
            }
          })
          .catch(() => {});
      }
    })
      .then((unlisten) => {
        if (disposed) {
          unlisten();
        } else {
          unlistenMainWin = unlisten;
        }
      })
      .catch(() => {});

    void listen<NoteEventPayload>(EVENT_APP_OPEN_NOTE, (event) => {
      void (async () => {
        await flushEditor();
        await openNoteInTab(event.payload.id);
      })();
    })
      .then((unlisten) => {
        if (disposed) {
          unlisten();
        } else {
          unlistenOpenNote = unlisten;
        }
      })
      .catch(() => {});

    void listen(EVENT_APP_OPEN_SETTINGS, () => {
      setSettingsOpen(true);
    })
      .then((unlisten) => {
        if (disposed) {
          unlisten();
        } else {
          unlistenOpenSettings = unlisten;
        }
      })
      .catch(() => {});

    void listen(EVENT_APP_OPEN_ABOUT, () => {
      setSettingsOpen(false);
      setAboutOpen(true);
    })
      .then((unlisten) => {
        if (disposed) {
          unlisten();
        } else {
          unlistenOpenAbout = unlisten;
        }
      })
      .catch(() => {});

    void listen<UpdateInfo>(EVENT_APP_UPDATE_AVAILABLE, (event) => {
      setAvailableUpdate(event.payload);
    })
      .then((unlisten) => {
        if (disposed) {
          unlisten();
        } else {
          unlistenUpdateAvailable = unlisten;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      if (unlistenMainWin) {
        unlistenMainWin();
      }
      if (unlistenOpenNote) {
        unlistenOpenNote();
      }
      if (unlistenOpenSettings) {
        unlistenOpenSettings();
      }
      if (unlistenOpenAbout) {
        unlistenOpenAbout();
      }
      if (unlistenUpdateAvailable) {
        unlistenUpdateAvailable();
      }
      unsubscribe();
    };
  }, [hydrateNotes, hydrateSettings, flushEditor, openNoteInTab]);

  // Keep "Follow system" theme synced when the OS switches dark/light appearance.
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

  const handleCloseMainWindow = useCallback(async () => {
    if (closingRef.current) {
      return;
    }
    closingRef.current = true;
    try {
      await flushEditor();
      await storeApi.closeMainWindow();
    } catch {
      try {
        await getCurrentWindow().destroy();
      } catch {
        try {
          await getCurrentWindow().hide();
        } catch {
          // Ignore outside Tauri runtime.
        }
      }
      closingRef.current = false;
    }
  }, [flushEditor]);

  // Track maximized state and flush pending autosave on window close and app quit.
  useEffect(() => {
    let unlistenClose: (() => void) | null = null;
    let unlistenWillQuit: (() => void) | null = null;
    let unlistenResized: (() => void) | null = null;
    let disposed = false;

    const registerLifecycleGuards = async () => {
      try {
        const win = getCurrentWindow();
        const maximized = await win.isMaximized();
        if (!disposed) {
          setIsMaximized(maximized);
        }

        const unlistenResize = await win.onResized(async () => {
          const nextMaximized = await win.isMaximized();
          if (!disposed) {
            setIsMaximized(nextMaximized);
          }
        });
        if (disposed) {
          unlistenResize();
        } else {
          unlistenResized = unlistenResize;
        }

        const unlisten = await win.onCloseRequested(async (event) => {
          if (closingRef.current) {
            return;
          }
          event.preventDefault();
          await handleCloseMainWindow();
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
      if (unlistenResized) {
        unlistenResized();
      }
    };
  }, [flushEditor, handleCloseMainWindow]);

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

  // Load reference backdrop image data URL whenever its saved filename changes.
  useEffect(() => {
    const filename = settings.backdrop.imageFilename;
    if (!filename) {
      return;
    }
    let cancelled = false;
    void storeApi
      .readBackdropImage(filename)
      .then((dataUrl) => {
        if (!cancelled) {
          setBackdropImageUrl(dataUrl);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBackdropImageUrl(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [settings.backdrop.imageFilename]);

  const handleChooseBackdropImage = useCallback(async () => {
    setFloatError(null);
    try {
      const info = await storeApi.pickBackdropImageDialog();
      if (!info) {
        return;
      }
      setBackdropImageUrl(info.dataUrl);
      await updateSettings({
        backdrop: {
          ...useSettingsStore.getState().settings.backdrop,
          kind: "image",
          imageFilename: info.filename,
        },
      });
      setInfoToast("Reference backdrop updated");
    } catch (err) {
      setFloatError(err instanceof Error ? err.message : String(err));
    }
  }, [updateSettings]);

  const handleExportNote = useCallback(
    async (id: string, format: "md" | "txt") => {
      setFloatError(null);
      await flushEditor();
      try {
        const savedPath = await storeApi.exportNoteDialog(id, format);
        if (savedPath) {
          setInfoToast(`Exported note (.${format})`);
        }
      } catch (err) {
        setFloatError(err instanceof Error ? err.message : String(err));
      }
    },
    [flushEditor],
  );

  const handleExportAllNotes = useCallback(async () => {
    setFloatError(null);
    await flushEditor();
    try {
      const count = await storeApi.exportAllNotesDialog();
      if (count !== null) {
        setInfoToast(
          `Exported ${count} ${count === 1 ? "note" : "notes"} to folder`,
        );
      }
    } catch (err) {
      setFloatError(err instanceof Error ? err.message : String(err));
    }
  }, [flushEditor]);

  const handleExportWorkspace = useCallback(async () => {
    setFloatError(null);
    await flushEditor();
    try {
      const savedPath = await storeApi.exportWorkspaceDialog();
      if (savedPath) {
        setInfoToast("Exported workspace (.json)");
      }
    } catch (err) {
      setFloatError(err instanceof Error ? err.message : String(err));
    }
  }, [flushEditor]);

  const handleIncomingFilePaths = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) {
        return;
      }
      setFloatError(null);
      await flushEditor();

      const classified = classifyDroppedPaths(paths);
      if (classified.unsupportedPaths.length > 0) {
        setFloatError(
          "Unsupported file format. Drop .md, .txt, .json, or PNG/JPG/WebP images (up to 10 MB).",
        );
        return;
      }

      try {
        const firstImage = classified.imagePaths[0];
        if (firstImage !== undefined) {
          const info = await storeApi.importBackdropImage(firstImage);
          setBackdropImageUrl(info.dataUrl);
          await updateSettings({
            backdrop: {
              ...useSettingsStore.getState().settings.backdrop,
              kind: "image",
              imageFilename: info.filename,
            },
          });
          setInfoToast("Reference backdrop updated");
        }

        if (classified.notePaths.length > 0) {
          const summary = await storeApi.importNoteFiles(classified.notePaths);
          await hydrateNotes();
          const firstImportedId = summary.noteIds[0];
          if (firstImportedId !== undefined) {
            await openNoteInTab(firstImportedId);
          }
          setInfoToast(
            `Imported ${summary.importedNotes} ${
              summary.importedNotes === 1 ? "note" : "notes"
            }`,
          );
        }

        const firstWorkspace = classified.workspacePaths[0];
        if (firstWorkspace !== undefined) {
          const inspection =
            await storeApi.inspectWorkspaceImport(firstWorkspace);
          setPendingWorkspaceImport(inspection);
        }
      } catch (err) {
        setFloatError(err instanceof Error ? err.message : String(err));
      }
    },
    [flushEditor, hydrateNotes, openNoteInTab, updateSettings],
  );

  const handlePickImportFiles = useCallback(async () => {
    setFloatError(null);
    try {
      const paths = await storeApi.pickImportFilesDialog();
      if (paths.length > 0) {
        await handleIncomingFilePaths(paths);
      }
    } catch (err) {
      setFloatError(err instanceof Error ? err.message : String(err));
    }
  }, [handleIncomingFilePaths]);

  const handleConfirmWorkspaceImport = useCallback(
    async (mode: WorkspaceImportMode) => {
      if (!pendingWorkspaceImport) {
        return;
      }
      const targetPath = pendingWorkspaceImport.path;
      setPendingWorkspaceImport(null);
      setFloatError(null);
      await flushEditor();
      try {
        const summary = await storeApi.importWorkspaceJson(targetPath, mode);
        await hydrateSettings();
        await hydrateNotes();
        const parts = [
          `${summary.importedNotes} ${
            summary.importedNotes === 1 ? "note" : "notes"
          }`,
        ];
        if (summary.importedStickies > 0) {
          parts.push(
            `${summary.importedStickies} ${
              summary.importedStickies === 1 ? "sticky" : "stickies"
            }`,
          );
        }
        const suffix =
          summary.skippedNotes > 0 ? ` (${summary.skippedNotes} skipped)` : "";
        setInfoToast(
          `${mode === "replace" ? "Restored" : "Merged"} ${parts.join(", ")}${suffix}`,
        );
      } catch (err) {
        setFloatError(err instanceof Error ? err.message : String(err));
      }
    },
    [flushEditor, hydrateNotes, hydrateSettings, pendingWorkspaceImport],
  );

  // Listen for native file drag-and-drop onto the main window.
  useEffect(() => {
    let disposed = false;
    let unlistenDrop: (() => void) | null = null;
    void (async () => {
      try {
        const unlisten = await getCurrentWebview().onDragDropEvent((event) => {
          if (disposed) {
            return;
          }
          if (event.payload.type === "enter" || event.payload.type === "over") {
            setIsDraggingFiles(true);
          } else if (event.payload.type === "leave") {
            setIsDraggingFiles(false);
          } else if (event.payload.type === "drop") {
            setIsDraggingFiles(false);
            void handleIncomingFilePaths(event.payload.paths);
          }
        });
        if (disposed) {
          unlisten();
        } else {
          unlistenDrop = unlisten;
        }
      } catch {
        // Ignore outside Tauri runtime.
      }
    })();

    return () => {
      disposed = true;
      if (unlistenDrop) {
        unlistenDrop();
      }
    };
  }, [handleIncomingFilePaths]);

  const handleCheckForUpdates = useCallback(async () => {
    setFloatError(null);
    setCheckingUpdates(true);
    try {
      const update = await storeApi.checkForUpdates();
      if (update) {
        setAvailableUpdate(update);
      } else {
        setInfoToast("Glass Notes is up to date");
      }
    } catch (err) {
      setFloatError(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingUpdates(false);
    }
  }, []);

  const handleInstallUpdate = useCallback(async () => {
    setFloatError(null);
    setInstallingUpdate(true);
    try {
      await flushEditor();
      await storeApi.installUpdate();
    } catch (err) {
      setInstallingUpdate(false);
      setFloatError(err instanceof Error ? err.message : String(err));
    }
  }, [flushEditor]);

  const handleToggleFloat = useCallback(async () => {
    setFloatError(null);
    await flushEditor();
    try {
      const next = await storeApi.setFloatMode(!isFloating);
      setIsFloating(next.floating);
    } catch (err) {
      setFloatError(err instanceof Error ? err.message : String(err));
    }
  }, [flushEditor, isFloating]);

  const handlePopOutSticky = useCallback(
    async (id: string) => {
      setFloatError(null);
      await flushEditor();
      try {
        await storeApi.openSticky(id);
      } catch (err) {
        setFloatError(err instanceof Error ? err.message : String(err));
      }
    },
    [flushEditor],
  );

  const handleStickiesOnly = useCallback(async () => {
    setFloatError(null);
    await flushEditor();
    try {
      const existingStickies = await storeApi.listStickies();
      if (existingStickies.length === 0) {
        const state = useNotesStore.getState();
        const targetId =
          state.activeTabId ?? state.selectedListNoteId ?? state.notes[0]?.id;
        if (!targetId) {
          setFloatError("Open or create a note before entering Stickies Only.");
          return;
        }
        await storeApi.openSticky(targetId);
      }
      await storeApi.setStickiesOnly(true);
    } catch (err) {
      setFloatError(err instanceof Error ? err.message : String(err));
    }
  }, [flushEditor]);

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
          if (!isFloating) {
            toggleSidebar();
          }
          break;
        }
        case "toggle-float": {
          void handleToggleFloat();
          break;
        }
        case "pop-out-sticky": {
          const state = useNotesStore.getState();
          const targetId = state.activeTabId ?? state.selectedListNoteId;
          if (targetId !== null) {
            void handlePopOutSticky(targetId);
          }
          break;
        }
        case "open-settings": {
          setSettingsOpen((open) => !open);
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
    isFloating,
    handleCreateNote,
    handleCloseTab,
    handleDeleteNote,
    handleToggleFloat,
    handlePopOutSticky,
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
  const error = notesError ?? settingsError ?? floatError;
  const isFloatingLayout = !isFloating && settings.layout === "floating";

  const workspaceContent = (
    <>
      {!isFloating && !sidebarCollapsed && (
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
          onPopOutSticky={(id) => {
            void handlePopOutSticky(id);
          }}
          onExportNote={(id) => {
            void handleExportNote(id, "md");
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
          onPopOutSticky={(id) => {
            void handlePopOutSticky(id);
          }}
          onReorderTabs={reorderTabs}
        />

        {activeTabId === null ? (
          <div className={styles.emptyState}>
            {!hasAnyNotes && filter === "all" ? (
              <>
                <h2 className={styles.emptyHeading}>No notes yet</h2>
                <p className={styles.emptyCopy}>Press {modLabel}+N to start</p>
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
                  Select a note from the sidebar or press {modLabel}+N for a new
                  note.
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
    </>
  );

  const effectiveBackdropImageUrl =
    settings.backdrop.imageFilename !== null ? backdropImageUrl : null;

  return (
    <div
      className={`${styles.shell} ${
        isMaximized ? styles.shellMaximized : ""
      } ${isFloatingLayout ? styles.shellFloating : ""} ${
        isFloating ? styles.shellCompactFloat : ""
      }`}
    >
      <BackdropLayer
        backdrop={settings.backdrop}
        imageDataUrl={effectiveBackdropImageUrl}
      />
      <div className={styles.shellTint} aria-hidden="true" />

      <div className={styles.shellForeground}>
        <TitleBar
          saveStatus={activeTabId !== null ? saveStatus : "idle"}
          sidebarCollapsed={sidebarCollapsed}
          isMaximized={isMaximized}
          isFloating={isFloating}
          settingsOpen={settingsOpen}
          settingsButtonRef={settingsButtonRef}
          onToggleSidebar={toggleSidebar}
          onToggleFloat={() => {
            void handleToggleFloat();
          }}
          onStickiesOnly={() => {
            void handleStickiesOnly();
          }}
          onToggleSettings={() => {
            setSettingsOpen((open) => !open);
          }}
          onMaximizeChange={setIsMaximized}
          onClose={handleCloseMainWindow}
        />

        {error !== null && (
          <div className={styles.errorBanner} role="alert">
            {error}
          </div>
        )}

        {isFloatingLayout ? (
          <FloatingPane
            paneRect={settings.paneRect}
            onPaneRectChange={(paneRect) => {
              void updateSettings({ paneRect });
            }}
          >
            {workspaceContent}
          </FloatingPane>
        ) : (
          <div className={styles.workspace}>{workspaceContent}</div>
        )}
      </div>

      {isDraggingFiles && (
        <div className={styles.dropOverlay} aria-live="polite">
          <span className={styles.dropTitle}>Drop to import</span>
          <span className={styles.dropSubtitle}>
            .md / .txt notes, .json workspace, or PNG / JPG / WebP backdrop
          </span>
        </div>
      )}

      {pendingWorkspaceImport !== null && (
        <div
          className={styles.modalScrim}
          role="dialog"
          aria-modal="true"
          aria-label="Import Glass Notes workspace"
        >
          <div className={styles.modalCard}>
            <h3 className={styles.modalTitle}>Import Glass Notes workspace</h3>
            <p className={styles.modalCopy}>
              Found {pendingWorkspaceImport.noteCount}{" "}
              {pendingWorkspaceImport.noteCount === 1 ? "note" : "notes"} and{" "}
              {pendingWorkspaceImport.stickyCount}{" "}
              {pendingWorkspaceImport.stickyCount === 1 ? "sticky" : "stickies"}
              . Choose <strong>Merge</strong> to skip existing IDs, or{" "}
              <strong>Replace everything</strong> (creates a backup first).
            </p>
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.modalButton}
                onClick={() => {
                  setPendingWorkspaceImport(null);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`${styles.modalButton} ${styles.modalButtonDanger}`}
                onClick={() => {
                  void handleConfirmWorkspaceImport("replace");
                }}
              >
                Replace everything
              </button>
              <button
                type="button"
                className={`${styles.modalButton} ${styles.modalButtonPrimary}`}
                onClick={() => {
                  void handleConfirmWorkspaceImport("merge");
                }}
              >
                Merge
              </button>
            </div>
          </div>
        </div>
      )}

      {settingsOpen && (
        <SettingsPopover
          settings={settings}
          hasActiveNote={activeTabId !== null}
          anchorRef={settingsButtonRef}
          onUpdate={(patch) => {
            void updateSettings(patch);
          }}
          onChooseBackdropImage={() => {
            void handleChooseBackdropImage();
          }}
          onExportCurrentNote={(format) => {
            if (activeTabId !== null) {
              void handleExportNote(activeTabId, format);
            }
          }}
          onExportAllNotes={() => {
            void handleExportAllNotes();
          }}
          onExportWorkspace={() => {
            void handleExportWorkspace();
          }}
          onImportFiles={() => {
            void handlePickImportFiles();
          }}
          onCheckForUpdates={() => {
            setSettingsOpen(false);
            void handleCheckForUpdates();
          }}
          onOpenAbout={() => {
            setSettingsOpen(false);
            setAboutOpen(true);
          }}
          onResetDefaults={() => {
            void resetSettings();
          }}
          onClose={() => {
            setSettingsOpen(false);
          }}
        />
      )}

      {aboutOpen && (
        <div
          className={styles.modalScrim}
          role="dialog"
          aria-modal="true"
          aria-label="About Glass Notes"
        >
          <div className={styles.modalCard}>
            <h3 className={styles.modalTitle}>
              {appInfo?.name ?? "Glass Notes"}
            </h3>
            <p className={styles.modalMeta}>
              Version {appInfo?.version ?? "1.0.0"}
            </p>
            <p className={styles.modalCopy}>
              A frosted-glass notepad with floating sticky-note windows and
              local Markdown storage.
            </p>
            <div className={styles.modalLinks}>
              <button
                type="button"
                className={styles.modalLink}
                onClick={() => {
                  const url =
                    appInfo?.releasesUrl ??
                    "https://github.com/logsar-dev/glasspad/releases";
                  void storeApi.openExternalUrl(url).catch((err) => {
                    setFloatError(
                      err instanceof Error ? err.message : String(err),
                    );
                  });
                }}
              >
                View releases on GitHub
              </button>
              <button
                type="button"
                className={styles.modalLink}
                onClick={() => {
                  void storeApi.openLogsFolder().catch((err) => {
                    setFloatError(
                      err instanceof Error ? err.message : String(err),
                    );
                  });
                }}
              >
                Open logs folder
              </button>
            </div>
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.modalButton}
                disabled={checkingUpdates}
                onClick={() => {
                  void handleCheckForUpdates();
                }}
              >
                {checkingUpdates ? "Checking..." : "Check for updates"}
              </button>
              <button
                type="button"
                className={`${styles.modalButton} ${styles.modalButtonPrimary}`}
                onClick={() => {
                  setAboutOpen(false);
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {availableUpdate !== null && (
        <div
          className={styles.modalScrim}
          role="dialog"
          aria-modal="true"
          aria-label="Update available"
        >
          <div className={styles.modalCard}>
            <h3 className={styles.modalTitle}>
              Glass Notes {availableUpdate.version} is available
            </h3>
            <p className={styles.modalMeta}>
              Current version: {availableUpdate.currentVersion}
            </p>
            {availableUpdate.body && (
              <pre className={styles.releaseNotes}>{availableUpdate.body}</pre>
            )}
            <p className={styles.modalCopy}>
              Your notes, stickies, and settings are preserved when updating.
            </p>
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.modalButton}
                disabled={installingUpdate}
                onClick={() => {
                  setAvailableUpdate(null);
                }}
              >
                Later
              </button>
              <button
                type="button"
                className={`${styles.modalButton} ${styles.modalButtonPrimary}`}
                disabled={installingUpdate}
                onClick={() => {
                  void handleInstallUpdate();
                }}
              >
                {installingUpdate ? "Installing..." : "Install & Restart"}
              </button>
            </div>
          </div>
        </div>
      )}

      {deletedToast !== null ? (
        <Toast
          key={deletedToast.noteId}
          message="Note deleted"
          actionLabel="Undo"
          onAction={() => {
            void undoDelete();
          }}
          onDismiss={dismissToast}
        />
      ) : infoToast !== null ? (
        <Toast
          key={infoToast}
          message={infoToast}
          onDismiss={() => {
            setInfoToast(null);
          }}
        />
      ) : null}
    </div>
  );
}
