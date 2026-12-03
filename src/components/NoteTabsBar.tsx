import React from 'react';
import { Plus, StickyNote, X } from 'lucide-react';
import { Note } from '../types';

interface NoteTabsBarProps {
  openNotes: Note[];
  activeNoteId: string;
  poppedOutNoteIds: Set<string>;
  onSelectTab: (noteId: string) => void;
  onCloseTab: (noteId: string) => void;
  onPopOutTab: (noteId: string) => void;
  onCreateTab: () => void;
}

export const NoteTabsBar: React.FC<NoteTabsBarProps> = ({
  openNotes,
  activeNoteId,
  poppedOutNoteIds,
  onSelectTab,
  onCloseTab,
  onPopOutTab,
  onCreateTab,
}) => {
  return (
    <div
      role="tablist"
      aria-label="Open note tabs"
      className="flex items-center gap-1 px-2.5 py-1.5 border-b glass-divider bg-slate-900/[0.025] dark:bg-white/[0.02] overflow-x-auto shrink-0"
    >
      {openNotes.map((note) => {
        const isActive = note.id === activeNoteId;
        const isPoppedOut = poppedOutNoteIds.has(note.id);
        const title = note.title.trim() || 'Untitled Note';

        return (
          <div
            key={note.id}
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelectTab(note.id)}
            className={`group flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer shrink-0 max-w-[210px] ${
              isActive
                ? 'bg-white/85 dark:bg-slate-800/90 text-slate-950 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.05]'
            }`}
          >
            <span className="truncate whitespace-nowrap">{title}</span>

            {/* Pop out this tab as a floating sticky note window */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPopOutTab(note.id);
              }}
              title={
                isPoppedOut
                  ? 'Focus open sticky window'
                  : 'Open tab as floating sticky window'
              }
              aria-label={`Open ${title} as sticky note window`}
              className={`p-1 rounded transition-colors shrink-0 cursor-pointer ${
                isPoppedOut
                  ? 'text-blue-600 dark:text-blue-400 bg-blue-500/12'
                  : 'text-slate-400 opacity-75 group-hover:opacity-100 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-900/6 dark:hover:bg-white/10'
              }`}
            >
              <StickyNote className="w-3 h-3" />
            </button>

            {openNotes.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(note.id);
                }}
                title="Close tab"
                aria-label={`Close ${title} tab`}
                className="p-0.5 rounded text-slate-400 opacity-70 group-hover:opacity-100 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        );
      })}

      <button
        type="button"
        onClick={onCreateTab}
        title="New note tab"
        aria-label="Create new note tab"
        className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
