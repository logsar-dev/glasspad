import React, { useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Eye,
  Palette,
  PenLine,
  PictureInPicture2,
  X,
} from 'lucide-react';
import { Note, StickyTint, StickyWindowState } from '../types';
import { countChecklists, countWords, toggleChecklistAtLine } from '../utils/markdown';
import { MarkdownPreview } from './MarkdownPreview';

interface StickyNoteWindowProps {
  sticky: StickyWindowState;
  note: Note;
  globalOpacity: number;
  fontSize: number;
  onFocus: () => void;
  onUpdateSticky: (patch: Partial<StickyWindowState>) => void;
  onCloseSticky: () => void;
  onOpenInPiP: () => void;
  onChangeTitle: (title: string) => void;
  onChangeContent: (content: string) => void;
}

const MIN_STICKY_WIDTH = 270;
const MIN_STICKY_HEIGHT = 230;

const TINT_OPTIONS: { id: StickyTint; label: string; swatchClass: string }[] = [
  {
    id: 'glass',
    label: 'Clear Glass',
    swatchClass: 'bg-slate-200 dark:bg-slate-700 border-slate-400/70',
  },
  {
    id: 'amber',
    label: 'Warm Amber',
    swatchClass: 'bg-amber-200 dark:bg-amber-700/80 border-amber-500/60',
  },
  {
    id: 'sage',
    label: 'Soft Sage',
    swatchClass: 'bg-emerald-200 dark:bg-emerald-800/80 border-emerald-500/60',
  },
  {
    id: 'sky',
    label: 'Sky Tint',
    swatchClass: 'bg-blue-200 dark:bg-blue-800/80 border-blue-500/60',
  },
  {
    id: 'rose',
    label: 'Rose Slate',
    swatchClass: 'bg-rose-200 dark:bg-rose-800/80 border-rose-500/60',
  },
];

export const StickyNoteWindow: React.FC<StickyNoteWindowProps> = ({
  sticky,
  note,
  globalOpacity,
  fontSize,
  onFocus,
  onUpdateSticky,
  onCloseSticky,
  onOpenInPiP,
  onChangeTitle,
  onChangeContent,
}) => {
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!appearanceOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setAppearanceOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [appearanceOpen]);

  const effectiveOpacity = sticky.opacity ?? globalOpacity;
  const opacityPercent = Math.round(effectiveOpacity * 100);
  const lowOpacity = effectiveOpacity < 0.62;

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input')) return;
    e.preventDefault();
    onFocus();

    const startX = e.clientX;
    const startY = e.clientY;
    const initialX = sticky.x;
    const initialY = sticky.y;

    const handleMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const maxX = Math.max(8, window.innerWidth - Math.min(sticky.width, window.innerWidth - 16) - 8);
      const maxY = Math.max(8, window.innerHeight - 52);
      onUpdateSticky({
        x: Math.min(maxX, Math.max(8, Math.round(initialX + dx))),
        y: Math.min(maxY, Math.max(8, Math.round(initialY + dy))),
      });
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const startResize = (
    e: React.PointerEvent<HTMLDivElement>,
    direction: 'se' | 'e' | 's'
  ) => {
    e.preventDefault();
    e.stopPropagation();
    onFocus();

    const startX = e.clientX;
    const startY = e.clientY;
    const initialW = sticky.width;
    const initialH = sticky.height;

    const handleMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const maxW = Math.max(MIN_STICKY_WIDTH, window.innerWidth - sticky.x - 12);
      const maxH = Math.max(MIN_STICKY_HEIGHT, window.innerHeight - sticky.y - 12);

      onUpdateSticky({
        width:
          direction === 'se' || direction === 'e'
            ? Math.min(maxW, Math.max(MIN_STICKY_WIDTH, Math.round(initialW + dx)))
            : initialW,
        height:
          direction === 'se' || direction === 's'
            ? Math.min(maxH, Math.max(MIN_STICKY_HEIGHT, Math.round(initialH + dy)))
            : initialH,
      });
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const insertChecklistItem = () => {
    const el = textareaRef.current;
    if (!el) {
      const prefix = note.content.length > 0 && !note.content.endsWith('\n') ? '\n- [ ] ' : '- [ ] ';
      onChangeContent(note.content + prefix);
      return;
    }
    const start = el.selectionStart;
    const lineStart = note.content.lastIndexOf('\n', start - 1) + 1;
    const next =
      note.content.slice(0, lineStart) + '- [ ] ' + note.content.slice(lineStart);
    onChangeContent(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + 6, start + 6);
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.shiftKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      insertChecklistItem();
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (start !== end) return;

      const lineStart = note.content.lastIndexOf('\n', start - 1) + 1;
      const currentLine = note.content.slice(lineStart, start);

      const checklistMatch = currentLine.match(/^(\s*[-*+]\s+\[)[ xX](\]\s+)(.*)$/);
      if (checklistMatch) {
        e.preventDefault();
        if (!checklistMatch[3].trim()) {
          const next = note.content.slice(0, lineStart) + note.content.slice(start);
          onChangeContent(next);
          requestAnimationFrame(() => el.setSelectionRange(lineStart, lineStart));
        } else {
          const insertion = `\n${checklistMatch[1]} ${checklistMatch[2]}`;
          const next = note.content.slice(0, start) + insertion + note.content.slice(start);
          onChangeContent(next);
          requestAnimationFrame(() =>
            el.setSelectionRange(start + insertion.length, start + insertion.length)
          );
        }
      }
    }
  };

  const words = countWords(note.content);
  const tasks = countChecklists(note.content);
  const responsiveWidth =
    typeof window !== 'undefined'
      ? Math.min(sticky.width, window.innerWidth - 16)
      : sticky.width;

  return (
    <div
      onPointerDown={onFocus}
      style={
        {
          left: `${sticky.x}px`,
          top: `${sticky.y}px`,
          width: `${responsiveWidth}px`,
          height: sticky.collapsed ? 'auto' : `${sticky.height}px`,
          zIndex: sticky.zIndex,
          '--sticky-alpha': effectiveOpacity.toFixed(2),
        } as React.CSSProperties
      }
      className={`fixed rounded-xl sticky-surface sticky-tint-${sticky.tint} flex flex-col overflow-hidden text-slate-900 dark:text-slate-100 select-text`}
    >
      {/* Draggable Sticky Title Bar */}
      <div
        onPointerDown={startDrag}
        className="flex items-center justify-between gap-1.5 px-3 py-2 border-b glass-divider cursor-grab active:cursor-grabbing select-none shrink-0"
      >
        <input
          type="text"
          value={note.title}
          onChange={(e) => onChangeTitle(e.target.value)}
          placeholder="Untitled Sticky"
          aria-label="Sticky note title"
          className={`flex-1 min-w-0 bg-transparent font-display text-[13px] font-semibold tracking-tight text-slate-950 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none truncate ${
            lowOpacity ? 'glass-legible-text' : ''
          }`}
        />

        <div className="flex items-center gap-0.5 shrink-0">
          {/* Write / Preview quick toggle */}
          {!sticky.collapsed && (
            <button
              type="button"
              onClick={() =>
                onUpdateSticky({
                  viewMode: sticky.viewMode === 'write' ? 'preview' : 'write',
                })
              }
              title={
                sticky.viewMode === 'write'
                  ? 'Switch to interactive preview'
                  : 'Switch to edit mode'
              }
              aria-label="Toggle sticky write and preview mode"
              className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/8 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              {sticky.viewMode === 'write' ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <PenLine className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          {/* Tint & Per-Sticky Opacity popover */}
          <div ref={popoverRef} className="relative">
            <button
              type="button"
              onClick={() => setAppearanceOpen((prev) => !prev)}
              title="Sticky tint and opacity"
              aria-label="Sticky tint and opacity"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                appearanceOpen
                  ? 'bg-blue-600/15 text-blue-600 dark:text-blue-400'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/8 dark:hover:bg-white/10'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
            </button>

            {appearanceOpen && (
              <div className="absolute right-0 top-full mt-1.5 z-50 w-56 rounded-xl glass-popover p-3 space-y-3 text-xs">
                <div>
                  <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-2">
                    Sticky Glass Tint
                  </span>
                  <div className="flex items-center justify-between gap-1.5">
                    {TINT_OPTIONS.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onUpdateSticky({ tint: t.id })}
                        title={t.label}
                        aria-label={t.label}
                        className={`w-7 h-7 rounded-lg border transition-transform cursor-pointer ${t.swatchClass} ${
                          sticky.tint === t.id
                            ? 'ring-2 ring-blue-600 dark:ring-blue-400 scale-105'
                            : 'hover:scale-105'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Sticky Opacity
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-200">
                      {opacityPercent}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={98}
                    step={1}
                    value={opacityPercent}
                    onChange={(e) =>
                      onUpdateSticky({ opacity: Number(e.target.value) / 100 })
                    }
                    className="w-full glass-slider cursor-pointer"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Pop into OS-level Always-on-Top PiP */}
          <button
            type="button"
            onClick={onOpenInPiP}
            title="Float this sticky above other desktop apps"
            aria-label="Float sticky on top of screen"
            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-900/8 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
          </button>

          {/* Collapse / Roll up sticky */}
          <button
            type="button"
            onClick={() => onUpdateSticky({ collapsed: !sticky.collapsed })}
            title={sticky.collapsed ? 'Expand sticky note' : 'Roll up sticky note'}
            aria-label={sticky.collapsed ? 'Expand sticky note' : 'Roll up sticky note'}
            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/8 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            {sticky.collapsed ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>

          {/* Close / Dock sticky window */}
          <button
            type="button"
            onClick={onCloseSticky}
            title="Close sticky window (note stays saved)"
            aria-label="Close sticky window"
            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-900/8 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      {!sticky.collapsed && (
        <>
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {sticky.viewMode === 'write' ? (
              <textarea
                ref={textareaRef}
                value={note.content}
                onChange={(e) => onChangeContent(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Jot down a quick note or - [ ] task..."
                aria-label="Sticky note content"
                style={{ fontSize: `${Math.max(13, fontSize - 1)}px` }}
                className={`flex-1 w-full resize-none bg-transparent px-3.5 py-3 leading-[1.6] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none ${
                  lowOpacity ? 'glass-legible-text' : ''
                }`}
              />
            ) : (
              <div className="flex-1 overflow-y-auto px-3.5 py-3">
                <MarkdownPreview
                  content={note.content}
                  onToggleChecklist={(lineIdx) =>
                    onChangeContent(toggleChecklistAtLine(note.content, lineIdx))
                  }
                  fontSize={Math.max(13, fontSize - 1)}
                  lowOpacity={lowOpacity}
                />
              </div>
            )}
          </div>

          {/* Slim Sticky Footer */}
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-t glass-divider text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
            <div className="flex items-center gap-2 font-mono tabular-nums truncate">
              {sticky.viewMode === 'write' && (
                <button
                  type="button"
                  onClick={insertChecklistItem}
                  title="Add checklist item"
                  className="inline-flex items-center gap-1 font-sans text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <CheckSquare className="w-3 h-3" />
                  <span>Task</span>
                </button>
              )}
              {sticky.viewMode === 'write' && <span aria-hidden="true">·</span>}
              <span>{words}w</span>
              {tasks.total > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {tasks.completed}/{tasks.total}
                  </span>
                </>
              )}
            </div>

            <span className="pr-3 text-[10px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
              Synced
            </span>
          </div>

          {/* Resize Handles */}
          <div
            onPointerDown={(e) => startResize(e, 'e')}
            aria-hidden="true"
            className="absolute top-10 right-0 bottom-3 w-1.5 cursor-ew-resize"
          />
          <div
            onPointerDown={(e) => startResize(e, 's')}
            aria-hidden="true"
            className="absolute left-3 right-3 bottom-0 h-1.5 cursor-ns-resize"
          />
          <div
            onPointerDown={(e) => startResize(e, 'se')}
            title="Resize sticky note"
            aria-hidden="true"
            className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-1"
          >
            <span className="w-2 h-2 border-r-2 border-b-2 border-slate-400/75 dark:border-slate-500/80 rounded-br-[2px]" />
          </div>
        </>
      )}
    </div>
  );
};
