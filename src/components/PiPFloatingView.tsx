import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ChevronDown,
  Moon,
  Plus,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { GlassSettings, Note, ViewMode } from '../types';
import { NoteEditor } from './NoteEditor';

interface PiPFloatingViewProps {
  notes: Note[];
  activeNote: Note;
  settings: GlassSettings;
  viewMode: ViewMode;
  onSelectNote: (id: string) => void;
  onCreateNote: () => void;
  onViewModeChange: (mode: ViewMode) => void;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onTogglePin: () => void;
  onDeleteNote: () => void;
  onUpdateSettings: (patch: Partial<GlassSettings>) => void;
  onReturnToTab: () => void;
  onNotify: (message: string) => void;
}

export const PiPFloatingView: React.FC<PiPFloatingViewProps> = ({
  notes,
  activeNote,
  settings,
  viewMode,
  onSelectNote,
  onCreateNote,
  onViewModeChange,
  onUpdateTitle,
  onUpdateContent,
  onTogglePin,
  onDeleteNote,
  onUpdateSettings,
  onReturnToTab,
  onNotify,
}) => {
  const [showQuickGlass, setShowQuickGlass] = useState(false);

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-100 dark:bg-[#0B111E] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Compact Floating Top Bar */}
      <header className="flex items-center justify-between gap-2 px-3 py-2 border-b glass-divider glass-sidebar shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <div className="relative flex-1 max-w-[200px]">
            <select
              aria-label="Switch active note"
              value={activeNote.id}
              onChange={(e) => onSelectNote(e.target.value)}
              className="w-full appearance-none pl-2.5 pr-7 py-1.5 rounded-lg text-xs font-medium bg-slate-900/[0.05] dark:bg-white/[0.08] text-slate-900 dark:text-slate-100 border border-slate-300/60 dark:border-slate-700/70 focus:outline-none focus:border-blue-500 cursor-pointer truncate"
            >
              {notes.map((n) => (
                <option
                  key={n.id}
                  value={n.id}
                  className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                >
                  {n.pinned ? '★ ' : ''}
                  {n.title.trim() || 'Untitled Note'}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          <button
            type="button"
            onClick={onCreateNote}
            title="New note"
            aria-label="New note"
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowQuickGlass((prev) => !prev)}
            title="Text & theme controls"
            aria-label="Toggle quick display controls"
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              showQuickGlass
                ? 'bg-blue-600/15 text-blue-600 dark:text-blue-400'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-900/6 dark:hover:bg-white/10'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
            }
            title={settings.theme === 'dark' ? 'Switch to light glass' : 'Switch to dark glass'}
            aria-label="Toggle light and dark theme"
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            {settings.theme === 'dark' ? (
              <Sun className="w-3.5 h-3.5" />
            ) : (
              <Moon className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onReturnToTab}
            title="Return notepad to main tab"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowDownLeft className="w-3.5 h-3.5" />
            <span>Dock</span>
          </button>
        </div>
      </header>

      {/* Collapsible quick text-size & tint bar */}
      {showQuickGlass && (
        <div className="px-3.5 py-2.5 border-b glass-divider bg-slate-900/[0.03] dark:bg-white/[0.04] flex items-center justify-between gap-4 text-xs shrink-0">
          <div className="flex items-center gap-2 flex-1">
            <span className="text-slate-600 dark:text-slate-400 whitespace-nowrap">Text</span>
            <input
              type="range"
              min={13}
              max={18}
              value={settings.fontSize}
              onChange={(e) => onUpdateSettings({ fontSize: Number(e.target.value) })}
              className="w-full glass-slider cursor-pointer"
            />
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200 w-8 text-right">
              {settings.fontSize}px
            </span>
          </div>
        </div>
      )}

      {/* Synchronized Compact Editor */}
      <div className="flex-1 min-h-0 flex flex-col glass-shell border-0 shadow-none">
        <NoteEditor
          note={activeNote}
          allNotes={notes}
          viewMode={viewMode}
          onViewModeChange={onViewModeChange}
          onChangeTitle={onUpdateTitle}
          onChangeContent={onUpdateContent}
          onTogglePin={onTogglePin}
          onDeleteNote={onDeleteNote}
          onNotify={onNotify}
          fontSize={settings.fontSize}
          compact
        />
      </div>
    </div>
  );
};
