import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownLeft,
  GripHorizontal,
  Info,
  Layers,
  Moon,
  PanelLeft,
  PictureInPicture2,
  Plus,
  SlidersHorizontal,
  StickyNote,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { CompatibilityModal } from './components/CompatibilityModal';
import { GlassControlsPopover } from './components/GlassControlsPopover';
import { NoteEditor } from './components/NoteEditor';
import { NoteSidebar } from './components/NoteSidebar';
import { NoteTabsBar } from './components/NoteTabsBar';
import { PiPFloatingView } from './components/PiPFloatingView';
import { StickyNoteWindow } from './components/StickyNoteWindow';
import { useDocumentPiP } from './hooks/useDocumentPiP';
import {
  GlassSettings,
  Note,
  NoteFilter,
  OverlayBounds,
  StickyTint,
  StickyWindowState,
  ToastMessage,
  ViewMode,
} from './types';
import {
  createNewNote,
  exportWorkspaceAsJson,
  loadActiveNoteId,
  loadNotes,
  loadOpenTabIds,
  loadSettings,
  loadStickyWindows,
  parseImportedFiles,
  saveActiveNoteId,
  saveNotes,
  saveOpenTabIds,
  saveSettings,
  saveStickyWindows,
} from './utils/storage';

const DARK_STUDIO_BACKDROP = '/src/assets/images/backdrop_dark_studio_1796242419664.jpg';
const LIGHT_STUDIO_BACKDROP = '/src/assets/images/backdrop_light_studio_1796242418875.jpg';

const MIN_OVERLAY_WIDTH = 420;
const MIN_OVERLAY_HEIGHT = 360;

export default function App() {
  const [notes, setNotes] = useState<Note[]>(() => loadNotes());
  const [activeNoteId, setActiveNoteId] = useState<string>(() =>
    loadActiveNoteId(loadNotes())
  );
  const [openTabIds, setOpenTabIds] = useState<string[]>(() =>
    loadOpenTabIds(loadNotes())
  );
  const [stickyWindows, setStickyWindows] = useState<StickyWindowState[]>(() =>
    loadStickyWindows(loadNotes())
  );
  const [mainWindowHidden, setMainWindowHidden] = useState<boolean>(false);
  const [settings, setSettings] = useState<GlassSettings>(() => loadSettings());

  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filter, setFilter] = useState<NoteFilter>('all');

  const [glassPopoverOpen, setGlassPopoverOpen] = useState<boolean>(false);
  const [compatModalOpen, setCompatModalOpen] = useState<boolean>(false);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [backdropImgFailed, setBackdropImgFailed] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  const toastTimerRef = useRef<number | null>(null);
  const dragDepthRef = useRef<number>(0);

  // Persist notes, tabs, sticky windows & active note automatically
  useEffect(() => {
    saveNotes(notes);
  }, [notes]);

  useEffect(() => {
    if (activeNoteId) {
      saveActiveNoteId(activeNoteId);
    }
  }, [activeNoteId]);

  useEffect(() => {
    saveOpenTabIds(openTabIds);
  }, [openTabIds]);

  useEffect(() => {
    saveStickyWindows(stickyWindows);
    if (stickyWindows.length === 0) {
      setMainWindowHidden(false);
    }
  }, [stickyWindows]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Track viewport size for responsive overlay fallback & split-view adaptation
  useEffect(() => {
    const handleResize = () => {
      const desktop = window.innerWidth >= 768;
      setIsDesktop(desktop);
      if (!desktop && viewMode === 'split') {
        setViewMode('write');
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [viewMode]);

  const showToast = useCallback(
    (
      text: string,
      options?: {
        tone?: ToastMessage['tone'];
        undoLabel?: string;
        onUndo?: () => void;
        durationMs?: number;
      }
    ) => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      const id = `toast-${Date.now()}`;
      setToast({
        id,
        text,
        tone: options?.tone ?? 'neutral',
        undoLabel: options?.undoLabel,
        onUndo: options?.onUndo,
      });
      toastTimerRef.current = window.setTimeout(() => {
        setToast((current) => (current?.id === id ? null : current));
      }, options?.durationMs ?? 4500);
    },
    []
  );

  const { isSupported: pipSupported, pipWindow, openPiP, closePiP } =
    useDocumentPiP(settings);

  const updateSettings = useCallback((patch: Partial<GlassSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const activeNote = useMemo(() => {
    return notes.find((n) => n.id === activeNoteId) ?? notes[0];
  }, [notes, activeNoteId]);

  const openNotes = useMemo(() => {
    const map = new Map(notes.map((n) => [n.id, n]));
    const resolved = openTabIds
      .map((id) => map.get(id))
      .filter((n): n is Note => Boolean(n));
    if (resolved.length === 0 && activeNote) {
      return [activeNote];
    }
    return resolved;
  }, [notes, openTabIds, activeNote]);

  const poppedOutNoteIds = useMemo(
    () => new Set(stickyWindows.map((s) => s.noteId)),
    [stickyWindows]
  );

  // Ensure activeNoteId stays valid
  useEffect(() => {
    if (!activeNote && notes.length > 0) {
      setActiveNoteId(notes[0].id);
    }
  }, [activeNote, notes]);

  const handleSelectNote = useCallback((id: string) => {
    setActiveNoteId(id);
    setOpenTabIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const handleCloseTab = useCallback(
    (id: string) => {
      setOpenTabIds((prev) => {
        if (prev.length <= 1) return prev;
        const idx = prev.indexOf(id);
        const next = prev.filter((tabId) => tabId !== id);
        if (activeNoteId === id && next.length > 0) {
          const fallbackId = next[Math.min(idx, next.length - 1)];
          setActiveNoteId(fallbackId);
        }
        return next;
      });
    },
    [activeNoteId]
  );

  const handleCreateNote = useCallback(() => {
    const fresh = createNewNote({ title: 'Untitled Note', content: '' });
    setNotes((prev) => [fresh, ...prev]);
    setActiveNoteId(fresh.id);
    setOpenTabIds((prev) => [fresh.id, ...prev]);
    setFilter('all');
    setSearchQuery('');
  }, []);

  const handleFocusSticky = useCallback((stickyId: string) => {
    setStickyWindows((prev) => {
      const highest = prev.reduce((max, s) => Math.max(max, s.zIndex), 30);
      return prev.map((s) =>
        s.id === stickyId ? { ...s, zIndex: highest + 1 } : s
      );
    });
  }, []);

  const handleOpenNoteAsSticky = useCallback(
    (noteId: string) => {
      const note = notes.find((n) => n.id === noteId);
      if (!note) return;

      setStickyWindows((prev) => {
        const existing = prev.find((s) => s.noteId === noteId);
        const highest = prev.reduce((max, s) => Math.max(max, s.zIndex), 30);
        if (existing) {
          return prev.map((s) =>
            s.id === existing.id
              ? { ...s, collapsed: false, zIndex: highest + 1 }
              : s
          );
        }

        const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        const width = Math.min(350, vw - 24);
        const height = Math.min(400, vh - 80);
        const offset = (prev.length % 5) * 32;
        const x = Math.max(16, Math.min(vw - width - 16, vw - width - 40 - offset));
        const y = Math.max(64, Math.min(vh - height - 20, 76 + offset));
        const tints: StickyTint[] = ['glass', 'amber', 'sky', 'sage', 'rose'];
        const nextTint = tints[prev.length % tints.length];

        const created: StickyWindowState = {
          id: `sticky-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          noteId,
          x,
          y,
          width,
          height,
          tint: nextTint,
          collapsed: false,
          zIndex: highest + 1,
          viewMode: 'write',
        };
        return [...prev, created];
      });

      showToast(`Opened "${note.title.trim() || 'Untitled Note'}" as a sticky window`);
    },
    [notes, showToast]
  );

  const handleCreateNewSticky = useCallback(() => {
    const fresh = createNewNote({ title: 'Quick Sticky', content: '- [ ] ' });
    setNotes((prev) => [fresh, ...prev]);
    setOpenTabIds((prev) => [fresh.id, ...prev]);
    setStickyWindows((prev) => {
      const highest = prev.reduce((max, s) => Math.max(max, s.zIndex), 30);
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
      const width = Math.min(350, vw - 24);
      const height = Math.min(390, vh - 80);
      const offset = (prev.length % 5) * 32;
      const tints: StickyTint[] = ['amber', 'sky', 'sage', 'rose', 'glass'];
      return [
        ...prev,
        {
          id: `sticky-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          noteId: fresh.id,
          x: Math.max(16, Math.min(vw - width - 16, 80 + offset)),
          y: Math.max(64, Math.min(vh - height - 20, 76 + offset)),
          width,
          height,
          tint: tints[prev.length % tints.length],
          collapsed: false,
          zIndex: highest + 1,
          viewMode: 'write',
        },
      ];
    });
  }, []);

  const handleUpdateSticky = useCallback(
    (stickyId: string, patch: Partial<StickyWindowState>) => {
      setStickyWindows((prev) =>
        prev.map((s) => (s.id === stickyId ? { ...s, ...patch } : s))
      );
    },
    []
  );

  const handleCloseSticky = useCallback((stickyId: string) => {
    setStickyWindows((prev) => prev.filter((s) => s.id !== stickyId));
  }, []);

  const handleOpenStickyInPiP = useCallback(
    async (noteId: string) => {
      setActiveNoteId(noteId);
      setOpenTabIds((prev) => (prev.includes(noteId) ? prev : [...prev, noteId]));
      if (pipSupported) {
        const opened = await openPiP();
        if (opened) {
          showToast('Sticky note is now floating on top of your screen');
          return;
        }
      }
      showToast(
        'OS-level Always-on-Top requires desktop Chrome or Edge. Your sticky remains floating inside this window.',
        { durationMs: 5000 }
      );
    },
    [pipSupported, openPiP, showToast]
  );

  // Global keyboard shortcut: Ctrl/Cmd + Alt + N for new note
  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleCreateNote();
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, [handleCreateNote]);

  const handleUpdateNoteTitleById = useCallback((noteId: string, title: string) => {
    const now = Date.now();
    setNotes((prev) =>
      prev.map((n) => (n.id === noteId ? { ...n, title, updatedAt: now } : n))
    );
  }, []);

  const handleUpdateNoteContentById = useCallback((noteId: string, content: string) => {
    const now = Date.now();
    setNotes((prev) =>
      prev.map((n) => (n.id === noteId ? { ...n, content, updatedAt: now } : n))
    );
  }, []);

  const handleUpdateTitle = useCallback(
    (title: string) => {
      if (!activeNote) return;
      handleUpdateNoteTitleById(activeNote.id, title);
    },
    [activeNote, handleUpdateNoteTitleById]
  );

  const handleUpdateContent = useCallback(
    (content: string) => {
      if (!activeNote) return;
      handleUpdateNoteContentById(activeNote.id, content);
    },
    [activeNote, handleUpdateNoteContentById]
  );

  const handleTogglePin = useCallback((id: string) => {
    setNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, pinned: !n.pinned, updatedAt: Date.now() } : n))
    );
  }, []);

  const handleDuplicateNote = useCallback(
    (id: string) => {
      const target = notes.find((n) => n.id === id);
      if (!target) return;
      const copy = createNewNote({
        title: `${target.title || 'Untitled Note'} (Copy)`,
        content: target.content,
        pinned: false,
      });
      setNotes((prev) => [copy, ...prev]);
      setActiveNoteId(copy.id);
      setOpenTabIds((prev) => [copy.id, ...prev]);
      showToast('Duplicated note');
    },
    [notes, showToast]
  );

  const handleDeleteNote = useCallback(
    (id: string) => {
      const targetIndex = notes.findIndex((n) => n.id === id);
      if (targetIndex === -1) return;
      const deletedNote = notes[targetIndex];
      const deletedStickies = stickyWindows.filter((s) => s.noteId === id);

      const remaining = notes.filter((n) => n.id !== id);
      if (remaining.length === 0) {
        const replacement = createNewNote({ title: 'Untitled Note', content: '' });
        setNotes([replacement]);
        setActiveNoteId(replacement.id);
        setOpenTabIds([replacement.id]);
      } else {
        setNotes(remaining);
        setOpenTabIds((prev) => {
          const filtered = prev.filter((tabId) => tabId !== id);
          return filtered.length > 0 ? filtered : [remaining[0].id];
        });
        if (activeNoteId === id) {
          const fallback = remaining[Math.min(targetIndex, remaining.length - 1)];
          setActiveNoteId(fallback.id);
        }
      }

      if (deletedStickies.length > 0) {
        setStickyWindows((prev) => prev.filter((s) => s.noteId !== id));
      }

      showToast(`Deleted "${deletedNote.title || 'Untitled Note'}"`, {
        undoLabel: 'Undo',
        durationMs: 6000,
        onUndo: () => {
          setNotes((current) => {
            if (current.some((n) => n.id === deletedNote.id)) return current;
            const restored = [...current];
            restored.splice(Math.min(targetIndex, restored.length), 0, deletedNote);
            return restored;
          });
          setActiveNoteId(deletedNote.id);
          setOpenTabIds((prev) =>
            prev.includes(deletedNote.id) ? prev : [deletedNote.id, ...prev]
          );
          if (deletedStickies.length > 0) {
            setStickyWindows((prev) => [...prev, ...deletedStickies]);
          }
        },
      });
    },
    [notes, activeNoteId, stickyWindows, showToast]
  );

  const handleImportFiles = useCallback(
    async (files: FileList | File[]) => {
      const { importedNotes, skipped } = await parseImportedFiles(files);
      if (importedNotes.length > 0) {
        setNotes((prev) => [...importedNotes, ...prev]);
        setActiveNoteId(importedNotes[0].id);
        setOpenTabIds((prev) => [
          ...importedNotes.slice(0, 3).map((n) => n.id),
          ...prev,
        ]);
        setFilter('all');
        setSearchQuery('');
        const label =
          importedNotes.length === 1
            ? `Imported "${importedNotes[0].title}"`
            : `Imported ${importedNotes.length} notes`;
        showToast(
          skipped > 0 ? `${label} (${skipped} unsupported skipped)` : label,
          { tone: 'success' }
        );
      } else {
        showToast('No supported .md, .txt, or .json notes found', { tone: 'error' });
      }
    },
    [showToast]
  );

  const handleExportWorkspace = useCallback(() => {
    exportWorkspaceAsJson(notes);
    showToast(`Backed up ${notes.length} notes to JSON`, { tone: 'success' });
  }, [notes, showToast]);

  const handleUploadBackdrop = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setBackdropImgFailed(false);
          updateSettings({
            backdropMode: 'custom',
            customBackdropDataUrl: reader.result,
          });
          showToast('Reference backdrop loaded behind glass');
        }
      };
      reader.readAsDataURL(file);
    },
    [updateSettings, showToast]
  );

  const resetOverlayBounds = useCallback(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const width = Math.min(960, Math.max(MIN_OVERLAY_WIDTH, vw - 120));
    const height = Math.min(660, Math.max(MIN_OVERLAY_HEIGHT, vh - 110));
    updateSettings({
      overlayBounds: {
        x: Math.max(24, Math.round((vw - width) / 2)),
        y: Math.max(24, Math.round((vh - height) / 2)),
        width,
        height,
      },
    });
  }, [updateSettings]);

  const handleFloatOnTopClick = useCallback(async () => {
    if (pipWindow && !pipWindow.closed) {
      closePiP();
      return;
    }

    if (pipSupported) {
      const opened = await openPiP();
      if (opened) {
        showToast('Glasspad is now floating on top of your screen');
        return;
      }
    }

    // Graceful fallback when Document PiP isn't supported or blocked in iframe
    if (isDesktop) {
      if (settings.layoutMode !== 'overlay') {
        updateSettings({ layoutMode: 'overlay' });
        resetOverlayBounds();
      }
      showToast(
        'Switched to draggable Floating Pane. Open Device Guide for browser Always-on-Top support.',
        { durationMs: 5500 }
      );
    } else {
      setCompatModalOpen(true);
    }
  }, [
    pipWindow,
    closePiP,
    pipSupported,
    openPiP,
    showToast,
    isDesktop,
    settings.layoutMode,
    updateSettings,
    resetOverlayBounds,
  ]);

  // Overlay drag & resize handlers
  const startOverlayDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDesktop || settings.layoutMode !== 'overlay') return;
    if ((e.target as HTMLElement).closest('button, input, select, a')) return;

    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const initial = settings.overlayBounds;

    const handleMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const maxX = Math.max(16, window.innerWidth - initial.width - 16);
      const maxY = Math.max(16, window.innerHeight - initial.height - 16);
      const next: OverlayBounds = {
        ...initial,
        x: Math.min(maxX, Math.max(16, initial.x + dx)),
        y: Math.min(maxY, Math.max(16, initial.y + dy)),
      };
      updateSettings({ overlayBounds: next });
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const startOverlayResize = (
    e: React.PointerEvent<HTMLDivElement>,
    direction: 'se' | 'e' | 's'
  ) => {
    if (!isDesktop || settings.layoutMode !== 'overlay') return;
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;
    const initial = settings.overlayBounds;

    const handleMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const maxWidth = window.innerWidth - initial.x - 16;
      const maxHeight = window.innerHeight - initial.y - 16;

      const next: OverlayBounds = {
        ...initial,
        width:
          direction === 'se' || direction === 'e'
            ? Math.min(maxWidth, Math.max(MIN_OVERLAY_WIDTH, initial.width + dx))
            : initial.width,
        height:
          direction === 'se' || direction === 's'
            ? Math.min(maxHeight, Math.max(MIN_OVERLAY_HEIGHT, initial.height + dy))
            : initial.height,
      };
      updateSettings({ overlayBounds: next });
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  // Drag-and-drop file import handlers
  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.types.includes('Files')) {
      dragDepthRef.current += 1;
      setIsDraggingFile(true);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleImportFiles(e.dataTransfer.files);
    }
  };

  const activeBackdropUrl =
    settings.backdropMode === 'custom' && settings.customBackdropDataUrl
      ? settings.customBackdropDataUrl
      : settings.theme === 'dark'
        ? DARK_STUDIO_BACKDROP
        : LIGHT_STUDIO_BACKDROP;

  // Reset image error flag when switching backdrop source
  useEffect(() => {
    setBackdropImgFailed(false);
  }, [activeBackdropUrl]);

  const isOverlayActive = isDesktop && settings.layoutMode === 'overlay';
  const isLowOpacity = settings.opacity < 0.62;
  const opacityPercent = Math.round(settings.opacity * 100);

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative h-screen w-screen overflow-hidden select-none"
    >
      {/* Ambient Backdrop Layer (demonstrates true frosted-glass visibility) */}
      <div
        aria-hidden="true"
        className={`fixed inset-0 -z-10 transition-colors duration-300 ${
          settings.theme === 'dark'
            ? 'bg-gradient-to-br from-[#0B111E] via-[#111B2E] to-[#080E1A]'
            : 'bg-gradient-to-br from-[#EEF2F6] via-[#E4EBF2] to-[#F8FAFC]'
        } ${settings.backdropMode === 'grid' ? 'glass-grid-backdrop' : ''}`}
      >
        {(settings.backdropMode === 'studio' ||
          (settings.backdropMode === 'custom' && settings.customBackdropDataUrl)) &&
          !backdropImgFailed && (
            <>
              <img
                src={activeBackdropUrl}
                alt={
                  settings.backdropMode === 'custom'
                    ? 'User uploaded reference backdrop'
                    : settings.theme === 'dark'
                      ? 'Minimalist evening studio architectural workspace'
                      : 'Minimalist daylight studio architectural workspace'
                }
                referrerPolicy="no-referrer"
                onError={() => setBackdropImgFailed(true)}
                className="h-full w-full object-cover object-center"
              />
              {/* Subtle tonal veil so background never fights glass contrast */}
              <div
                className={`absolute inset-0 ${
                  settings.theme === 'dark' ? 'bg-slate-950/20' : 'bg-white/15'
                }`}
              />
            </>
          )}
      </div>

      {/* Main Content Area: Either PiP Docked Banner or Interactive Glasspad Shell */}
      {pipWindow && !pipWindow.closed ? (
        <div className="h-full w-full flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl glass-shell p-7 text-center text-slate-900 dark:text-slate-100 select-text">
            <div className="w-11 h-11 rounded-xl bg-blue-600/12 dark:bg-blue-500/18 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
              <PictureInPicture2 className="w-5 h-5" />
            </div>
            <h1 className="font-display text-lg font-semibold tracking-tight mt-4">
              Glasspad is floating on top
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
              Your notes, checklists, and theme stay live in the floating window while you work in other apps. Keep this tab open until you&apos;re done.
            </p>
            <div className="mt-5 flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => pipWindow.focus()}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-300/70 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 hover:bg-slate-900/5 dark:hover:bg-white/8 transition-colors whitespace-nowrap cursor-pointer"
              >
                Focus Floating Window
              </button>
              <button
                type="button"
                onClick={closePiP}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                <ArrowDownLeft className="w-3.5 h-3.5" />
                <span>Return to Tab</span>
              </button>
            </div>
          </div>
        </div>
      ) : mainWindowHidden && stickyWindows.length > 0 ? (
        /* Stickies-Only Mode: Compact floating launcher to restore main workspace or spawn another sticky */
        <div className="fixed bottom-5 left-5 z-20 flex items-center gap-2 rounded-xl glass-popover px-3 py-2 text-xs text-slate-900 dark:text-slate-100">
          <button
            type="button"
            onClick={() => setMainWindowHidden(false)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-medium bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Open Glasspad</span>
          </button>
          <button
            type="button"
            onClick={handleCreateNewSticky}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Sticky</span>
          </button>
        </div>
      ) : (
        <div
          className={
            isOverlayActive
              ? 'relative h-full w-full'
              : 'h-full w-full flex items-center justify-center p-0 md:p-5 lg:p-7'
          }
        >
          {/* Main Translucent Glasspad Shell */}
          <div
            style={
              isOverlayActive
                ? {
                    position: 'absolute',
                    left: `${settings.overlayBounds.x}px`,
                    top: `${settings.overlayBounds.y}px`,
                    width: `${settings.overlayBounds.width}px`,
                    height: `${settings.overlayBounds.height}px`,
                  }
                : undefined
            }
            className={`glass-shell flex flex-col overflow-hidden text-slate-900 dark:text-slate-100 select-text ${
              isOverlayActive
                ? 'rounded-2xl'
                : 'h-full w-full md:max-w-[1240px] md:max-h-[860px] md:rounded-2xl rounded-none border-0 md:border'
            }`}
          >
            {/* Single-Row Top Bar (<= 52px on mobile to stay well within 15% cap) */}
            <header
              onPointerDown={startOverlayDrag}
              className={`h-[52px] shrink-0 flex items-center justify-between gap-3 px-3 md:px-4 border-b glass-divider ${
                isOverlayActive ? 'cursor-grab active:cursor-grabbing' : ''
              }`}
            >
              {/* Zone 1: Sidebar toggle + Single-line Brand Wordmark */}
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    if (isDesktop) {
                      setSidebarOpen((prev) => !prev);
                    } else {
                      setMobileDrawerOpen((prev) => !prev);
                    }
                  }}
                  aria-label="Toggle notes sidebar"
                  title="Toggle sidebar"
                  className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                >
                  <PanelLeft className="w-4 h-4" />
                </button>

                <span className="font-display text-[15px] font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0">
                  Glasspad
                </span>

                {isOverlayActive && (
                  <span
                    title="Drag header to reposition floating pane"
                    className="hidden sm:inline-flex items-center gap-1 ml-1 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0"
                  >
                    <GripHorizontal className="w-3.5 h-3.5" />
                    <span>Drag</span>
                  </span>
                )}
              </div>

              {/* Zone 2 & 3: Utility triggers + Primary CTA */}
              <div className="flex items-center gap-1.5 shrink-0">
                {stickyWindows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMainWindowHidden(true)}
                    title="Hide main window and keep only floating sticky notes visible"
                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <StickyNote className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Stickies Only</span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                      {stickyWindows.length}
                    </span>
                  </button>
                )}

                {/* Glass Opacity / Surface Popover */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setGlassPopoverOpen((prev) => !prev)}
                    aria-expanded={glassPopoverOpen}
                    aria-label="Glass opacity and surface settings"
                    title="Adjust glass opacity, blur, and backdrop"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      glassPopoverOpen
                        ? 'bg-blue-600/12 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-900/6 dark:hover:bg-white/10'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Glass</span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                      {opacityPercent}%
                    </span>
                  </button>

                  <GlassControlsPopover
                    open={glassPopoverOpen}
                    onClose={() => setGlassPopoverOpen(false)}
                    settings={settings}
                    onUpdateSettings={updateSettings}
                    onResetOverlayBounds={resetOverlayBounds}
                    onUploadBackdrop={handleUploadBackdrop}
                  />
                </div>

                {/* Quick Light / Dark Glass toggle */}
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({
                      theme: settings.theme === 'dark' ? 'light' : 'dark',
                    })
                  }
                  aria-label={
                    settings.theme === 'dark'
                      ? 'Switch to light frosted glass'
                      : 'Switch to dark frosted glass'
                  }
                  title={
                    settings.theme === 'dark'
                      ? 'Switch to light glass'
                      : 'Switch to dark glass'
                  }
                  className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                >
                  {settings.theme === 'dark' ? (
                    <Sun className="w-4 h-4" />
                  ) : (
                    <Moon className="w-4 h-4" />
                  )}
                </button>

                {/* Device Compatibility Info */}
                <button
                  type="button"
                  onClick={() => setCompatModalOpen(true)}
                  aria-label="Device and Always-on-Top compatibility guide"
                  title="Device & Always-on-Top guide"
                  className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                >
                  <Info className="w-4 h-4" />
                </button>

                {/* Primary CTA: Float on Top */}
                <button
                  type="button"
                  onClick={handleFloatOnTopClick}
                  className="ml-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 text-white shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                >
                  <PictureInPicture2 className="w-3.5 h-3.5" />
                  <span>Float on Top</span>
                </button>
              </div>
            </header>

            {/* Workspace Body: Collapsible Sidebar + Tabbed Note Editor */}
            <div className="relative flex-1 min-h-0 flex overflow-hidden">
              {/* Desktop Sidebar */}
              {isDesktop && sidebarOpen && (
                <div className="w-[260px] shrink-0 h-full">
                  <NoteSidebar
                    notes={notes}
                    activeNoteId={activeNote?.id ?? ''}
                    searchQuery={searchQuery}
                    filter={filter}
                    onSearchChange={setSearchQuery}
                    onFilterChange={setFilter}
                    onSelectNote={handleSelectNote}
                    onCreateNote={handleCreateNote}
                    onTogglePin={handleTogglePin}
                    onOpenAsSticky={handleOpenNoteAsSticky}
                    onDuplicateNote={handleDuplicateNote}
                    onDeleteNote={handleDeleteNote}
                    onImportFiles={handleImportFiles}
                    onExportWorkspace={handleExportWorkspace}
                  />
                </div>
              )}

              {/* Mobile Slide-Over Sidebar Drawer */}
              {!isDesktop && mobileDrawerOpen && (
                <div
                  className="absolute inset-0 z-30 flex bg-slate-950/45 backdrop-blur-xs"
                  onMouseDown={(e) => {
                    if (e.target === e.currentTarget) setMobileDrawerOpen(false);
                  }}
                >
                  <div className="w-[280px] max-w-[85%] h-full shadow-xl">
                    <NoteSidebar
                      notes={notes}
                      activeNoteId={activeNote?.id ?? ''}
                      searchQuery={searchQuery}
                      filter={filter}
                      onSearchChange={setSearchQuery}
                      onFilterChange={setFilter}
                      onSelectNote={handleSelectNote}
                      onCreateNote={handleCreateNote}
                      onTogglePin={handleTogglePin}
                      onOpenAsSticky={handleOpenNoteAsSticky}
                      onDuplicateNote={handleDuplicateNote}
                      onDeleteNote={handleDeleteNote}
                      onImportFiles={handleImportFiles}
                      onExportWorkspace={handleExportWorkspace}
                      onCloseMobile={() => setMobileDrawerOpen(false)}
                    />
                  </div>
                </div>
              )}

              {/* Tabbed Note Editor Column */}
              <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
                <NoteTabsBar
                  openNotes={openNotes}
                  activeNoteId={activeNote?.id ?? ''}
                  poppedOutNoteIds={poppedOutNoteIds}
                  onSelectTab={handleSelectNote}
                  onCloseTab={handleCloseTab}
                  onPopOutTab={handleOpenNoteAsSticky}
                  onCreateTab={handleCreateNote}
                />

                {activeNote && (
                  <NoteEditor
                    note={activeNote}
                    allNotes={notes}
                    viewMode={viewMode}
                    onViewModeChange={setViewMode}
                    onChangeTitle={handleUpdateTitle}
                    onChangeContent={handleUpdateContent}
                    onTogglePin={() => handleTogglePin(activeNote.id)}
                    onOpenAsSticky={() => handleOpenNoteAsSticky(activeNote.id)}
                    isStickyOpen={poppedOutNoteIds.has(activeNote.id)}
                    onDeleteNote={() => handleDeleteNote(activeNote.id)}
                    onNotify={(msg) => showToast(msg)}
                    fontSize={settings.fontSize}
                    lowOpacity={isLowOpacity}
                    compact={!isDesktop}
                  />
                )}
              </div>
            </div>

            {/* Resize Handles when in Floating Overlay Pane mode */}
            {isOverlayActive && (
              <>
                <div
                  onPointerDown={(e) => startOverlayResize(e, 'e')}
                  aria-hidden="true"
                  className="absolute top-14 right-0 bottom-4 w-2 cursor-ew-resize"
                />
                <div
                  onPointerDown={(e) => startOverlayResize(e, 's')}
                  aria-hidden="true"
                  className="absolute left-4 right-4 bottom-0 h-2 cursor-ns-resize"
                />
                <div
                  onPointerDown={(e) => startOverlayResize(e, 'se')}
                  title="Resize floating pane"
                  aria-hidden="true"
                  className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-1"
                >
                  <span className="w-2 h-2 border-r-2 border-b-2 border-slate-400/70 dark:border-slate-500/80 rounded-br-[2px]" />
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Floating Pop-Out Sticky Note Windows */}
      {!pipWindow &&
        stickyWindows.map((sticky) => {
          const stickyNote = notes.find((n) => n.id === sticky.noteId);
          if (!stickyNote) return null;
          return (
            <StickyNoteWindow
              key={sticky.id}
              sticky={sticky}
              note={stickyNote}
              globalOpacity={settings.opacity}
              fontSize={settings.fontSize}
              onFocus={() => handleFocusSticky(sticky.id)}
              onUpdateSticky={(patch) => handleUpdateSticky(sticky.id, patch)}
              onCloseSticky={() => handleCloseSticky(sticky.id)}
              onOpenInPiP={() => handleOpenStickyInPiP(sticky.noteId)}
              onChangeTitle={(title) =>
                handleUpdateNoteTitleById(sticky.noteId, title)
              }
              onChangeContent={(content) =>
                handleUpdateNoteContentById(sticky.noteId, content)
              }
            />
          );
        })}

      {/* Synchronized Document Picture-in-Picture Portal */}
      {pipWindow &&
        !pipWindow.closed &&
        activeNote &&
        createPortal(
          <PiPFloatingView
            notes={notes}
            activeNote={activeNote}
            settings={settings}
            viewMode={viewMode}
            onSelectNote={setActiveNoteId}
            onCreateNote={handleCreateNote}
            onViewModeChange={setViewMode}
            onUpdateTitle={handleUpdateTitle}
            onUpdateContent={handleUpdateContent}
            onTogglePin={() => handleTogglePin(activeNote.id)}
            onDeleteNote={() => handleDeleteNote(activeNote.id)}
            onUpdateSettings={updateSettings}
            onReturnToTab={closePiP}
            onNotify={(msg) => showToast(msg)}
          />,
          pipWindow.document.body
        )}

      {/* Drag-and-Drop File Import Overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-sm p-6 pointer-events-none">
          <div className="rounded-2xl glass-popover px-8 py-7 text-center max-w-sm">
            <Upload className="w-7 h-7 text-blue-600 dark:text-blue-400 mx-auto" />
            <p className="font-display text-base font-semibold text-slate-950 dark:text-white mt-3">
              Drop files to import
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              Supports Markdown (.md), Plain Text (.txt), and Glasspad backups (.json)
            </p>
          </div>
        </div>
      )}

      {/* Device Compatibility Modal */}
      <CompatibilityModal
        open={compatModalOpen}
        onClose={() => setCompatModalOpen(false)}
        pipSupported={pipSupported}
      />

      {/* Non-intrusive Toast Notification with Optional Undo */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl glass-popover px-4 py-3 flex items-center gap-3 text-xs text-slate-900 dark:text-slate-100"
        >
          <span className="leading-snug">{toast.text}</span>
          {toast.onUndo && toast.undoLabel && (
            <button
              type="button"
              onClick={() => {
                toast.onUndo?.();
                setToast(null);
              }}
              className="font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              {toast.undoLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
