import React, { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Check,
  CheckSquare,
  Code,
  Columns2,
  Copy,
  Download,
  Eye,
  Heading1,
  Heading2,
  Italic,
  List,
  PenLine,
  Pin,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { Note, ViewMode } from '../types';
import { countChecklists, countWords, toggleChecklistAtLine } from '../utils/markdown';
import {
  exportNoteAsMarkdown,
  exportNoteAsText,
  exportWorkspaceAsJson,
} from '../utils/storage';
import { MarkdownPreview } from './MarkdownPreview';

interface NoteEditorProps {
  note: Note;
  allNotes: Note[];
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  onChangeTitle: (title: string) => void;
  onChangeContent: (content: string) => void;
  onTogglePin: () => void;
  onOpenAsSticky?: () => void;
  isStickyOpen?: boolean;
  onDeleteNote: () => void;
  onNotify: (message: string) => void;
  fontSize?: number;
  lowOpacity?: boolean;
  compact?: boolean;
}

export const NoteEditor: React.FC<NoteEditorProps> = ({
  note,
  allNotes,
  viewMode,
  onViewModeChange,
  onChangeTitle,
  onChangeContent,
  onTogglePin,
  onOpenAsSticky,
  isStickyOpen = false,
  onDeleteNote,
  onNotify,
  fontSize = 15,
  lowOpacity = false,
  compact = false,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const effectiveViewMode: ViewMode = compact && viewMode === 'split' ? 'write' : viewMode;

  useEffect(() => {
    if (!exportOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [exportOpen]);

  const applyWrapSyntax = (prefix: string, suffix = prefix, placeholder = 'text') => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = note.content.slice(start, end) || placeholder;
    const next =
      note.content.slice(0, start) + prefix + selected + suffix + note.content.slice(end);
    onChangeContent(next);

    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    });
  };

  const applyLinePrefix = (prefix: string) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const lineStart = note.content.lastIndexOf('\n', start - 1) + 1;
    const currentLineEnd = note.content.indexOf('\n', start);
    const lineEnd = currentLineEnd === -1 ? note.content.length : currentLineEnd;
    const lineText = note.content.slice(lineStart, lineEnd);

    let nextLine: string;
    let cursorDelta: number;
    if (lineText.startsWith(prefix)) {
      nextLine = lineText.slice(prefix.length);
      cursorDelta = -prefix.length;
    } else {
      nextLine = prefix + lineText;
      cursorDelta = prefix.length;
    }

    const next = note.content.slice(0, lineStart) + nextLine + note.content.slice(lineEnd);
    onChangeContent(next);

    requestAnimationFrame(() => {
      el.focus();
      const nextCursor = Math.max(lineStart, start + cursorDelta);
      el.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.metaKey || e.ctrlKey;

    if (mod && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      applyWrapSyntax('**', '**', 'bold');
      return;
    }

    if (mod && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      applyWrapSyntax('*', '*', 'italic');
      return;
    }

    if (mod && e.shiftKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      applyLinePrefix('- [ ] ');
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = note.content.slice(0, start) + '  ' + note.content.slice(end);
      onChangeContent(next);
      requestAnimationFrame(() => {
        el.setSelectionRange(start + 2, start + 2);
      });
      return;
    }

    // Smart list & checklist continuation on Enter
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
          // Empty checklist line -> exit list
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
        return;
      }

      const bulletMatch = currentLine.match(/^(\s*[-*+]\s+)(.*)$/);
      if (bulletMatch) {
        e.preventDefault();
        if (!bulletMatch[2].trim()) {
          const next = note.content.slice(0, lineStart) + note.content.slice(start);
          onChangeContent(next);
          requestAnimationFrame(() => el.setSelectionRange(lineStart, lineStart));
        } else {
          const insertion = `\n${bulletMatch[1]}`;
          const next = note.content.slice(0, start) + insertion + note.content.slice(start);
          onChangeContent(next);
          requestAnimationFrame(() =>
            el.setSelectionRange(start + insertion.length, start + insertion.length)
          );
        }
      }
    }
  };

  const handleToggleChecklist = (lineIndex: number) => {
    const updated = toggleChecklistAtLine(note.content, lineIndex);
    onChangeContent(updated);
  };

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(note.content);
      setCopied(true);
      onNotify('Copied Markdown to clipboard');
      setTimeout(() => setCopied(false), 1600);
    } catch {
      onNotify('Clipboard access blocked by browser');
    }
  };

  const words = countWords(note.content);
  const chars = note.content.length;
  const tasks = countChecklists(note.content);

  const viewOptions: { id: ViewMode; label: string; icon: React.ReactNode }[] = compact
    ? [
        { id: 'write', label: 'Write', icon: <PenLine className="w-3.5 h-3.5" /> },
        { id: 'preview', label: 'Preview', icon: <Eye className="w-3.5 h-3.5" /> },
      ]
    : [
        { id: 'write', label: 'Write', icon: <PenLine className="w-3.5 h-3.5" /> },
        { id: 'split', label: 'Split', icon: <Columns2 className="w-3.5 h-3.5" /> },
        { id: 'preview', label: 'Preview', icon: <Eye className="w-3.5 h-3.5" /> },
      ];

  return (
    <div className="flex-1 min-w-0 h-full flex flex-col">
      {/* Note title & contextual actions */}
      <div
        className={`flex items-center justify-between gap-3 border-b glass-divider ${
          compact ? 'px-3.5 py-2' : 'px-5 py-3'
        }`}
      >
        <input
          type="text"
          value={note.title}
          onChange={(e) => onChangeTitle(e.target.value)}
          placeholder="Untitled Note"
          aria-label="Note title"
          className={`flex-1 min-w-0 bg-transparent font-display font-semibold tracking-tight text-slate-950 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none ${
            compact ? 'text-base' : 'text-lg'
          } ${lowOpacity ? 'glass-legible-text' : ''}`}
        />

        <div className="flex items-center gap-1 shrink-0">
          {!compact && onOpenAsSticky && (
            <button
              type="button"
              onClick={onOpenAsSticky}
              title={
                isStickyOpen
                  ? 'Focus floating sticky window'
                  : 'Pop out this tab as a sticky note window'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isStickyOpen
                  ? 'bg-blue-600/12 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/6 dark:hover:bg-white/10'
              }`}
            >
              <StickyNote className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {isStickyOpen ? 'Sticky Open' : 'Sticky Window'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onTogglePin}
            aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
            title={note.pinned ? 'Unpin note' : 'Pin note'}
            className={`p-2 rounded-lg transition-colors cursor-pointer ${
              note.pinned
                ? 'text-blue-600 dark:text-blue-400 bg-blue-500/12'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/8'
            }`}
          >
            <Pin className={`w-4 h-4 ${note.pinned ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleCopyMarkdown}
            aria-label="Copy note Markdown"
            title="Copy Markdown"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/8 transition-colors cursor-pointer"
          >
            {copied ? (
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
          </button>

          {!compact && (
            <div ref={exportMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setExportOpen((prev) => !prev)}
                aria-label="Export note"
                title="Export note"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/8 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
              </button>

              {exportOpen && (
                <div className="absolute right-0 top-full mt-1.5 z-40 w-48 rounded-xl glass-popover p-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      exportNoteAsMarkdown(note);
                      setExportOpen(false);
                      onNotify('Exported note as Markdown (.md)');
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Export as Markdown (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      exportNoteAsText(note);
                      setExportOpen(false);
                      onNotify('Exported note as Plain Text (.txt)');
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Export as Plain Text (.txt)
                  </button>
                  <div className="my-1 border-t glass-divider" />
                  <button
                    type="button"
                    onClick={() => {
                      exportWorkspaceAsJson(allNotes);
                      setExportOpen(false);
                      onNotify('Exported full workspace backup (.json)');
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Export All Notes (.json)
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onDeleteNote}
            aria-label="Delete note"
            title="Delete note"
            className="p-2 rounded-lg text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-slate-900/5 dark:hover:bg-white/8 transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Formatting toolbar + view mode switcher */}
      <div
        className={`flex items-center justify-between gap-2 border-b glass-divider overflow-x-auto ${
          compact ? 'px-3 py-1.5' : 'px-5 py-2'
        }`}
      >
        <div className="flex items-center gap-0.5 shrink-0">
          {effectiveViewMode !== 'preview' ? (
            <>
              <button
                type="button"
                onClick={() => applyLinePrefix('# ')}
                title="Heading 1"
                aria-label="Heading 1"
                className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <Heading1 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyLinePrefix('## ')}
                title="Heading 2"
                aria-label="Heading 2"
                className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <Heading2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyWrapSyntax('**', '**', 'bold')}
                title="Bold (Ctrl/Cmd + B)"
                aria-label="Bold"
                className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyWrapSyntax('*', '*', 'italic')}
                title="Italic (Ctrl/Cmd + I)"
                aria-label="Italic"
                className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyWrapSyntax('`', '`', 'code')}
                title="Inline Code"
                aria-label="Inline Code"
                className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <Code className="w-3.5 h-3.5" />
              </button>
              <span
                aria-hidden="true"
                className="mx-1 h-4 w-px bg-slate-300/60 dark:bg-slate-700/70"
              />
              <button
                type="button"
                onClick={() => applyLinePrefix('- ')}
                title="Bullet List"
                aria-label="Bullet List"
                className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyLinePrefix('- [ ] ')}
                title="Checklist (Ctrl/Cmd + Shift + L)"
                aria-label="Checklist"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckSquare className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                {!compact && <span>Task</span>}
              </button>
            </>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Click any checkbox to toggle completion
            </span>
          )}
        </div>

        {/* Segmented view mode buttons */}
        <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.06] shrink-0">
          {viewOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => onViewModeChange(option.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                effectiveViewMode === option.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {option.icon}
              <span>{option.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Main Editor / Split / Preview Area */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {(effectiveViewMode === 'write' || effectiveViewMode === 'split') && (
          <div
            className={`h-full flex flex-col ${
              effectiveViewMode === 'split'
                ? 'w-1/2 border-r glass-divider'
                : 'w-full'
            }`}
          >
            <textarea
              ref={textareaRef}
              value={note.content}
              onChange={(e) => onChangeContent(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Write in Markdown... Use - [ ] for interactive checklists."
              aria-label="Note content editor"
              spellCheck
              style={{ fontSize: `${fontSize}px` }}
              className={`flex-1 w-full resize-none bg-transparent leading-[1.68] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none ${
                compact ? 'p-3.5' : 'px-6 py-5'
              } ${lowOpacity ? 'glass-legible-text' : ''}`}
            />
          </div>
        )}

        {(effectiveViewMode === 'preview' || effectiveViewMode === 'split') && (
          <div
            className={`h-full overflow-y-auto ${
              effectiveViewMode === 'split' ? 'w-1/2' : 'w-full'
            } ${compact ? 'p-3.5' : 'px-6 py-5'}`}
          >
            <MarkdownPreview
              content={note.content}
              onToggleChecklist={handleToggleChecklist}
              fontSize={fontSize}
              lowOpacity={lowOpacity}
            />
          </div>
        )}
      </div>

      {/* Clean unboxed footer metadata */}
      <div
        className={`flex items-center justify-between gap-4 border-t glass-divider text-[11px] text-slate-500 dark:text-slate-400 ${
          compact ? 'px-3.5 py-1.5' : 'px-5 py-2'
        }`}
      >
        <div className="flex items-center gap-2 font-mono tabular-nums truncate">
          <span>{words} words</span>
          {!compact && (
            <>
              <span aria-hidden="true">·</span>
              <span>{chars} chars</span>
            </>
          )}
          {tasks.total > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {tasks.completed}/{tasks.total} tasks
              </span>
            </>
          )}
        </div>
        <span className="whitespace-nowrap shrink-0">Saved locally</span>
      </div>
    </div>
  );
};
