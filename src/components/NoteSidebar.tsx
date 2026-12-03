import React, { useMemo, useRef } from 'react';
import {
  CopyPlus,
  Download,
  Pin,
  Plus,
  Search,
  StickyNote,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Note, NoteFilter } from '../types';
import {
  countChecklists,
  formatRelativeTime,
  getPlainTextPreview,
} from '../utils/markdown';

interface NoteSidebarProps {
  notes: Note[];
  activeNoteId: string;
  searchQuery: string;
  filter: NoteFilter;
  onSearchChange: (q: string) => void;
  onFilterChange: (filter: NoteFilter) => void;
  onSelectNote: (id: string) => void;
  onCreateNote: () => void;
  onTogglePin: (id: string) => void;
  onOpenAsSticky: (id: string) => void;
  onDuplicateNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onImportFiles: (files: FileList) => void;
  onExportWorkspace: () => void;
  onCloseMobile?: () => void;
}

export const NoteSidebar: React.FC<NoteSidebarProps> = ({
  notes,
  activeNoteId,
  searchQuery,
  filter,
  onSearchChange,
  onFilterChange,
  onSelectNote,
  onCreateNote,
  onTogglePin,
  onOpenAsSticky,
  onDuplicateNote,
  onDeleteNote,
  onImportFiles,
  onExportWorkspace,
  onCloseMobile,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...notes]
      .filter((note) => {
        if (filter === 'pinned' && !note.pinned) return false;
        if (filter === 'checklists' && countChecklists(note.content).total === 0) return false;
        if (!q) return true;
        return (
          note.title.toLowerCase().includes(q) ||
          note.content.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
  }, [notes, searchQuery, filter]);

  const filterTabs: { id: NoteFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'pinned', label: 'Pinned' },
    { id: 'checklists', label: 'Tasks' },
  ];

  return (
    <aside className="h-full w-full flex flex-col glass-sidebar border-r">
      {/* Search & New Note */}
      <div className="p-3 space-y-2.5 border-b glass-divider">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search notes..."
              aria-label="Search notes"
              className="w-full h-9 pl-8 pr-7 rounded-lg text-xs bg-slate-900/[0.04] dark:bg-white/[0.06] border border-slate-300/50 dark:border-slate-700/60 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              onCreateNote();
              onCloseMobile?.();
            }}
            aria-label="Create new note"
            title="New note (Ctrl/Cmd + Alt + N)"
            className="h-9 w-9 shrink-0 rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {/* Clean segmented filter buttons */}
        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.06]">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onFilterChange(tab.id)}
              className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Note List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {filteredNotes.length === 0 ? (
          <div className="px-3 py-10 text-center">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              No matching notes
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {searchQuery || filter !== 'all'
                ? 'Try clearing your filter or create a fresh note.'
                : 'Create your first note to get started.'}
            </p>
            {(searchQuery || filter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  onFilterChange('all');
                }}
                className="mt-3 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          filteredNotes.map((note) => {
            const isActive = note.id === activeNoteId;
            const tasks = countChecklists(note.content);
            const preview = getPlainTextPreview(note.content);

            return (
              <div
                key={note.id}
                onClick={() => {
                  onSelectNote(note.id);
                  onCloseMobile?.();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectNote(note.id);
                    onCloseMobile?.();
                  }
                }}
                className={`group relative rounded-lg px-3 py-2.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-500 ${
                  isActive
                    ? 'bg-blue-600/12 dark:bg-blue-500/18 text-slate-950 dark:text-white'
                    : 'hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.05] text-slate-800 dark:text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {note.pinned && (
                      <Pin className="w-3 h-3 shrink-0 text-blue-600 dark:text-blue-400 fill-current" />
                    )}
                    <span className="font-display text-[13px] font-semibold truncate">
                      {note.title.trim() || 'Untitled Note'}
                    </span>
                  </div>

                  {/* Quick hover actions */}
                  <div
                    className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onOpenAsSticky(note.id);
                        onCloseMobile?.();
                      }}
                      aria-label="Open note as sticky window"
                      title="Open as sticky window"
                      className="p-1 rounded text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 cursor-pointer"
                    >
                      <StickyNote className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onTogglePin(note.id)}
                      aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
                      title={note.pinned ? 'Unpin' : 'Pin'}
                      className="p-1 rounded text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 cursor-pointer"
                    >
                      <Pin className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicateNote(note.id)}
                      aria-label="Duplicate note"
                      title="Duplicate"
                      className="p-1 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                    >
                      <CopyPlus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteNote(note.id)}
                      aria-label="Delete note"
                      title="Delete"
                      className="p-1 rounded text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-400 truncate mt-0.5">
                  {preview}
                </p>

                {/* Unboxed quiet metadata with typographic separator */}
                <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  <span>{formatRelativeTime(note.updatedAt)}</span>
                  {tasks.total > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {tasks.completed}/{tasks.total} tasks
                      </span>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer import & backup controls */}
      <div className="p-2.5 border-t glass-divider flex items-center justify-between gap-2">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".md,.markdown,.txt,.json"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onImportFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.08] transition-colors whitespace-nowrap cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Import</span>
        </button>
        <button
          type="button"
          onClick={onExportWorkspace}
          title="Export all notes as a JSON backup"
          className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.08] transition-colors whitespace-nowrap cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Backup</span>
        </button>
      </div>
    </aside>
  );
};
