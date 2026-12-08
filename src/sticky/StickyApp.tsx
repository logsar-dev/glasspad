import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { MarkdownEditor } from "../editor";
import {
  applySettingsToDocument,
  EVENT_APP_WILL_QUIT,
  EVENT_NOTE_CHANGED,
  EVENT_NOTE_DELETED,
  EVENT_NOTES_RELOADED,
  EVENT_STICKY_CHANGED,
  EVENT_WORKSPACE_CHANGED,
  MAX_SURFACE_OPACITY,
  MIN_SURFACE_OPACITY,
  storeApi,
  useSettingsStore,
  WORKSPACE_KEY_SETTINGS,
  type Note,
  type NoteEventPayload,
  type SaveStatus,
  type StickyEventPayload,
  type StickyPatch,
  type StickyRecord,
  type StickyTint,
  type WorkspaceEventPayload,
} from "../state";
import {
  applyStickyAppearanceToDocument,
  clampStickyOpacity,
  DEFAULT_STICKY_OPACITY,
  DEFAULT_STICKY_TINT,
  shouldExpandBeforeMenu,
  STICKY_TINT_OPTIONS,
  toggleRollUp,
} from "./stickyHelpers";
import styles from "./StickyApp.module.css";

export interface StickyAppProps {
  noteId: string;
}

function makeFallbackSticky(noteId: string): StickyRecord {
  return {
    noteId,
    monitor: "",
    x: null,
    y: null,
    w: 280,
    h: 280,
    tint: DEFAULT_STICKY_TINT,
    opacity: DEFAULT_STICKY_OPACITY,
    rolledUp: false,
    onTop: true,
    clickThrough: false,
  };
}

export function StickyApp({ noteId }: StickyAppProps) {
  const settings = useSettingsStore((state) => state.settings);
  const hydrateSettings = useSettingsStore((state) => state.hydrate);
  const handleSettingsChanged = useSettingsStore(
    (state) => state.handleSettingsChanged,
  );

  const [note, setNote] = useState<Note | null>(null);
  const [sticky, setSticky] = useState<StickyRecord>(() =>
    makeFallbackSticky(noteId),
  );
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [menuOpen, setMenuOpen] = useState(false);

  const dirtyRef = useRef(false);
  const closingRef = useRef(false);
  const flushEditorRef = useRef<(() => Promise<void>) | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);

  const flushEditor = useCallback(async () => {
    if (flushEditorRef.current) {
      await flushEditorRef.current();
    }
  }, []);

  // Re-apply sticky tint and opacity whenever sticky options or global
  // theme/textShadow settings change.
  useEffect(() => {
    applySettingsToDocument(settings);
    applyStickyAppearanceToDocument(
      sticky.tint,
      sticky.opacity,
      settings.textShadow,
    );
  }, [settings, sticky.tint, sticky.opacity]);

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
        applyStickyAppearanceToDocument(
          sticky.tint,
          sticky.opacity,
          current.textShadow,
        );
      }
    };
    media.addEventListener("change", handleChange);
    return () => {
      media.removeEventListener("change", handleChange);
    };
  }, [sticky.tint, sticky.opacity]);

  // Hydrate settings, note, sticky state, and subscribe to live backend events.
  useEffect(() => {
    let disposed = false;
    const unlisteners: (() => void)[] = [];

    const loadInitial = async () => {
      await hydrateSettings();
      try {
        const [loadedNote, loadedSticky] = await Promise.all([
          storeApi.getNote(noteId),
          storeApi.getSticky(noteId),
        ]);
        if (disposed) {
          return;
        }
        if (loadedNote && loadedNote.deleted_at === null) {
          setNote(loadedNote);
          setSaveStatus("saved");
        }
        if (loadedSticky) {
          setSticky(loadedSticky);
        }
      } catch {
        // Ignore outside Tauri runtime.
      }
    };

    const subscribeEvents = async () => {
      try {
        const u1 = await listen<NoteEventPayload>(
          EVENT_NOTE_CHANGED,
          (event) => {
            if (event.payload.id !== noteId) {
              return;
            }
            void storeApi
              .getNote(noteId)
              .then((updated) => {
                if (disposed || !updated || updated.deleted_at !== null) {
                  return;
                }
                setNote((prev) => {
                  // Protect local unsaved typing while still updating title/metadata.
                  if (dirtyRef.current && prev !== null) {
                    return { ...updated, body: prev.body };
                  }
                  return updated;
                });
              })
              .catch(() => {});
          },
        );
        if (disposed) {
          u1();
        } else {
          unlisteners.push(u1);
        }

        const u2 = await listen<NoteEventPayload>(
          EVENT_NOTE_DELETED,
          (event) => {
            if (event.payload.id === noteId) {
              closingRef.current = true;
              void getCurrentWindow().close();
            }
          },
        );
        if (disposed) {
          u2();
        } else {
          unlisteners.push(u2);
        }

        const u3 = await listen<StickyEventPayload>(
          EVENT_STICKY_CHANGED,
          (event) => {
            if (event.payload.noteId !== noteId) {
              return;
            }
            void storeApi
              .getSticky(noteId)
              .then((updated) => {
                if (!disposed && updated) {
                  setSticky(updated);
                }
              })
              .catch(() => {});
          },
        );
        if (disposed) {
          u3();
        } else {
          unlisteners.push(u3);
        }

        const u4 = await listen<WorkspaceEventPayload>(
          EVENT_WORKSPACE_CHANGED,
          (event) => {
            if (event.payload.key === WORKSPACE_KEY_SETTINGS) {
              void handleSettingsChanged();
            }
          },
        );
        if (disposed) {
          u4();
        } else {
          unlisteners.push(u4);
        }

        const u5 = await listen(EVENT_APP_WILL_QUIT, async () => {
          try {
            await flushEditor();
          } finally {
            await storeApi.readyToQuit();
          }
        });
        if (disposed) {
          u5();
        } else {
          unlisteners.push(u5);
        }

        const u7 = await listen(EVENT_NOTES_RELOADED, () => {
          void Promise.all([
            storeApi.getNote(noteId),
            storeApi.getSticky(noteId),
          ])
            .then(([updatedNote, updatedSticky]) => {
              if (disposed) {
                return;
              }
              if (updatedNote && updatedNote.deleted_at === null) {
                setNote((prev) => {
                  if (dirtyRef.current && prev !== null) {
                    return { ...updatedNote, body: prev.body };
                  }
                  return updatedNote;
                });
              }
              if (updatedSticky) {
                setSticky(updatedSticky);
              }
            })
            .catch(() => {});
        });
        if (disposed) {
          u7();
        } else {
          unlisteners.push(u7);
        }

        const win = getCurrentWindow();
        const u6 = await win.onCloseRequested(async (event) => {
          if (closingRef.current) {
            return;
          }
          event.preventDefault();
          closingRef.current = true;
          try {
            await flushEditor();
          } catch {
            // Still close the sticky even if flushing throws.
          }
          try {
            await storeApi.closeSticky(noteId);
          } catch {
            try {
              await win.hide();
            } catch {
              // Ignore outside Tauri runtime.
            }
            closingRef.current = false;
          }
        });
        if (disposed) {
          u6();
        } else {
          unlisteners.push(u6);
        }
      } catch {
        // Ignore outside Tauri runtime.
      }
    };

    void loadInitial();
    void subscribeEvents();

    const handleBeforeUnload = () => {
      void flushEditor();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      disposed = true;
      window.removeEventListener("beforeunload", handleBeforeUnload);
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, [noteId, hydrateSettings, handleSettingsChanged, flushEditor]);

  // Dismiss options popover on outside click or Escape.
  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const handlePointerDown = (event: globalThis.MouseEvent) => {
      const target = event.target as Node | null;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        !menuTriggerRef.current?.contains(target)
      ) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const handleDirtyChange = useCallback((_id: string, dirty: boolean) => {
    dirtyRef.current = dirty;
    if (dirty) {
      setSaveStatus("saving");
    }
  }, []);

  const handleSaveNote = useCallback(async (id: string, body: string) => {
    const updated = await storeApi.updateNote(id, body);
    setNote(updated);
  }, []);

  const applyStickyPatch = useCallback(
    async (patch: StickyPatch) => {
      setSticky((prev) => ({
        ...prev,
        ...(patch.tint !== undefined ? { tint: patch.tint } : {}),
        ...(patch.opacity !== undefined
          ? { opacity: clampStickyOpacity(patch.opacity) }
          : {}),
        ...(patch.rolledUp !== undefined ? { rolledUp: patch.rolledUp } : {}),
        ...(patch.onTop !== undefined ? { onTop: patch.onTop } : {}),
        ...(patch.clickThrough !== undefined
          ? { clickThrough: patch.clickThrough }
          : {}),
      }));
      try {
        const saved = await storeApi.updateSticky(noteId, patch);
        setSticky(saved);
      } catch {
        // Keep optimistic state if outside runtime.
      }
    },
    [noteId],
  );

  const handleToggleRollUp = useCallback(() => {
    const nextRolledUp = toggleRollUp(sticky);
    if (nextRolledUp) {
      setMenuOpen(false);
      void flushEditor();
    }
    void applyStickyPatch({ rolledUp: nextRolledUp });
  }, [sticky, flushEditor, applyStickyPatch]);

  const handleTitleBarDoubleClick = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button")) {
      return;
    }
    handleToggleRollUp();
  };

  const handleClose = useCallback(async () => {
    if (closingRef.current) {
      return;
    }
    closingRef.current = true;
    try {
      await flushEditor();
    } catch {
      // Still close the sticky even if flushing throws.
    }
    try {
      await storeApi.closeSticky(noteId);
    } catch {
      try {
        await getCurrentWindow().hide();
      } catch {
        // Ignore outside Tauri runtime.
      }
      closingRef.current = false;
    }
  }, [flushEditor, noteId]);

  const handleShowMainWindow = useCallback(() => {
    setMenuOpen(false);
    void storeApi.showMainWindow();
  }, []);

  const displayTitle = note?.title?.trim() ? note.title : "Untitled";
  const opacityPercent = Math.round(sticky.opacity * 100);

  return (
    <div
      className={`${styles.shell} ${sticky.rolledUp ? styles.shellRolled : ""}`}
    >
      <header
        className={styles.titleBar}
        data-tauri-drag-region
        onDoubleClick={handleTitleBarDoubleClick}
      >
        <div className={styles.titleGroup} data-tauri-drag-region>
          <span
            className={styles.tintDot}
            title={`Tint: ${sticky.tint}`}
            aria-hidden="true"
          />
          <span className={styles.title} data-tauri-drag-region>
            {displayTitle}
          </span>
          {sticky.clickThrough && (
            <span
              className={styles.clickThroughBadge}
              title="Click-through enabled — press Show/Hide stickies hotkey to turn off"
            >
              Click-through
            </span>
          )}
          {saveStatus === "error" && (
            <span className={styles.statusError} aria-live="polite">
              Not saved
            </span>
          )}
        </div>

        <div className={styles.actions} data-tauri-drag-region="false">
          <button
            ref={menuTriggerRef}
            type="button"
            className={`${styles.iconButton} ${
              menuOpen ? styles.iconButtonActive : ""
            }`}
            aria-label="Sticky options"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="Sticky options"
            data-tauri-drag-region="false"
            onClick={() => {
              if (shouldExpandBeforeMenu(sticky, !menuOpen)) {
                void applyStickyPatch({ rolledUp: false });
              }
              setMenuOpen((open) => !open);
            }}
          >
            ⋯
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label={sticky.rolledUp ? "Expand sticky" : "Roll up sticky"}
            aria-pressed={sticky.rolledUp}
            title={sticky.rolledUp ? "Expand" : "Roll up"}
            data-tauri-drag-region="false"
            onClick={handleToggleRollUp}
          >
            {sticky.rolledUp ? "▾" : "▴"}
          </button>
          <button
            type="button"
            className={`${styles.iconButton} ${styles.closeButton}`}
            aria-label="Close sticky"
            title="Close sticky"
            data-tauri-drag-region="false"
            onClick={() => {
              void handleClose();
            }}
          >
            ×
          </button>
        </div>
      </header>

      {menuOpen && (
        <div
          ref={menuRef}
          className={styles.menuPopover}
          role="dialog"
          aria-label="Sticky options"
        >
          <div className={styles.menuSection}>
            <div className={styles.menuLabelRow}>
              <span>Tint</span>
              <span>{sticky.tint}</span>
            </div>
            <div className={styles.tintRow} role="radiogroup" aria-label="Tint">
              {STICKY_TINT_OPTIONS.map((option) => {
                const active = sticky.tint === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={option.label}
                    title={option.label}
                    className={`${styles.tintSwatchButton} ${
                      active ? styles.tintSwatchButtonActive : ""
                    }`}
                    onClick={() => {
                      void applyStickyPatch({
                        tint: option.value as StickyTint,
                      });
                    }}
                  >
                    <span
                      className={styles.tintSwatchCircle}
                      style={{ backgroundColor: option.swatch }}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <div className={styles.menuSection}>
            <div className={styles.menuLabelRow}>
              <label htmlFor={`sticky-opacity-${noteId}`}>Opacity</label>
              <span>{opacityPercent}%</span>
            </div>
            <input
              id={`sticky-opacity-${noteId}`}
              type="range"
              className={styles.slider}
              min={Math.round(MIN_SURFACE_OPACITY * 100)}
              max={Math.round(MAX_SURFACE_OPACITY * 100)}
              step={1}
              value={opacityPercent}
              onChange={(event) => {
                const nextOpacity = Number(event.target.value) / 100;
                void applyStickyPatch({ opacity: nextOpacity });
              }}
            />
          </div>

          <div className={styles.menuDivider} role="separator" />

          <button
            type="button"
            className={styles.toggleRow}
            aria-pressed={sticky.onTop}
            onClick={() => {
              void applyStickyPatch({ onTop: !sticky.onTop });
            }}
          >
            <span>Always on top</span>
            <span
              className={`${styles.togglePill} ${
                sticky.onTop ? styles.togglePillOn : ""
              }`}
            >
              {sticky.onTop ? "On" : "Off"}
            </span>
          </button>

          <button
            type="button"
            className={styles.toggleRow}
            aria-pressed={sticky.clickThrough}
            onClick={() => {
              const next = !sticky.clickThrough;
              if (next) {
                setMenuOpen(false);
              }
              void applyStickyPatch({ clickThrough: next });
            }}
          >
            <span>Click-through</span>
            <span
              className={`${styles.togglePill} ${
                sticky.clickThrough ? styles.togglePillOn : ""
              }`}
            >
              {sticky.clickThrough ? "On" : "Off"}
            </span>
          </button>

          <button
            type="button"
            className={styles.toggleRow}
            aria-pressed={sticky.rolledUp}
            onClick={handleToggleRollUp}
          >
            <span>Roll up</span>
            <span
              className={`${styles.togglePill} ${
                sticky.rolledUp ? styles.togglePillOn : ""
              }`}
            >
              {sticky.rolledUp ? "On" : "Off"}
            </span>
          </button>

          <div className={styles.menuDivider} role="separator" />

          <button
            type="button"
            className={styles.actionButton}
            onClick={handleShowMainWindow}
          >
            Show main window
          </button>
        </div>
      )}

      {!sticky.rolledUp && (
        <main className={styles.body}>
          {note === null ? (
            <div className={styles.loading}>Loading note...</div>
          ) : (
            <MarkdownEditor
              key={note.id}
              noteId={note.id}
              body={note.body}
              autoFocus
              onDirtyChange={handleDirtyChange}
              onSaveStatusChange={setSaveStatus}
              onSave={handleSaveNote}
              flushRef={flushEditorRef}
            />
          )}
        </main>
      )}
    </div>
  );
}
