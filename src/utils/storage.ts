import { GlassSettings, Note, StickyWindowState } from '../types';

const NOTES_STORAGE_KEY = 'glasspad.notes.v1';
const ACTIVE_NOTE_KEY = 'glasspad.activeNoteId.v1';
const SETTINGS_STORAGE_KEY = 'glasspad.settings.v1';
const TABS_STORAGE_KEY = 'glasspad.tabs.v1';
const STICKIES_STORAGE_KEY = 'glasspad.stickies.v1';

export const DEFAULT_SETTINGS: GlassSettings = {
  theme: 'dark',
  opacity: 0.78,
  blur: 18,
  backdropMode: 'studio',
  customBackdropDataUrl: null,
  layoutMode: 'docked',
  overlayBounds: {
    x: 96,
    y: 52,
    width: 960,
    height: 640,
  },
  fontSize: 15,
};

export function createInitialNotes(): Note[] {
  const now = Date.now();
  return [
    {
      id: 'note-welcome',
      title: 'Welcome to Glasspad',
      pinned: true,
      createdAt: now - 1000 * 60 * 14,
      updatedAt: now - 1000 * 60 * 2,
      content: `# Floating notes, zero friction

Use **Glasspad** to keep thoughts, tasks, and reference snippets visible while you work.

## Try it right now
- [x] Switch between **Dark** and **Light** frosted glass in the top bar
- [ ] Adjust **Opacity** and **Blur** under Glass Settings to reveal the backdrop
- [ ] Click **Float on Top** to pop this notepad above other desktop windows
- [ ] Click any checkbox in **Split** or **Preview** mode to mark it complete

## Quick shortcuts
- \`Ctrl/Cmd + B\` for **bold** and \`Ctrl/Cmd + I\` for *italic*
- \`Ctrl/Cmd + Shift + L\` to insert a new checklist item
- Drag and drop any \`.md\`, \`.txt\`, or \`.json\` file here to import instantly

> Tip: Switch to **Floating Pane** inside Glass Settings to drag and resize this window over a custom reference screenshot.`,
    },
    {
      id: 'note-daily-checklist',
      title: 'Daily Focus Checklist',
      pinned: false,
      createdAt: now - 1000 * 60 * 95,
      updatedAt: now - 1000 * 60 * 28,
      content: `## Morning Priorities
- [x] Review project notes before standup
- [x] Outline key questions for design sync
- [ ] Draft release checklist for Friday handoff
- [ ] Export backup of research notes as Markdown

## Notes & Scratchpad
Keep key links or code snippets handy while switching tabs:

\`\`\`bash
# Quick local backup reminder
# Use Export -> Workspace JSON anytime
\`\`\``,
    },
    {
      id: 'note-reading-clips',
      title: 'Research & Lecture Clips',
      pinned: false,
      createdAt: now - 1000 * 60 * 60 * 5,
      updatedAt: now - 1000 * 60 * 60 * 2,
      content: `## Reading Highlights
Keep Glasspad floating on the side of your screen while watching a video or reading a long PDF.

- Capture timestamps and quotes without switching windows
- Lower opacity to ~45% when skimming background slides
- Use **Export as .md** to move finished notes into any knowledge base`,
    },
  ];
}

export function loadNotes(): Note[] {
  try {
    const raw = localStorage.getItem(NOTES_STORAGE_KEY);
    if (!raw) return createInitialNotes();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return createInitialNotes();
    }
    return parsed.filter(
      (item): item is Note =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.content === 'string'
    );
  } catch {
    return createInitialNotes();
  }
}

export function saveNotes(notes: Note[]): void {
  try {
    localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadActiveNoteId(notes: Note[]): string {
  try {
    const saved = localStorage.getItem(ACTIVE_NOTE_KEY);
    if (saved && notes.some((n) => n.id === saved)) {
      return saved;
    }
  } catch {
    // Fallback below
  }
  return notes[0]?.id ?? '';
}

export function saveActiveNoteId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_NOTE_KEY, id);
  } catch {
    // Ignore
  }
}

export function loadSettings(): GlassSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      opacity:
        typeof parsed.opacity === 'number'
          ? Math.min(0.98, Math.max(0.3, parsed.opacity))
          : DEFAULT_SETTINGS.opacity,
      blur:
        typeof parsed.blur === 'number'
          ? Math.min(24, Math.max(0, parsed.blur))
          : DEFAULT_SETTINGS.blur,
      overlayBounds: {
        ...DEFAULT_SETTINGS.overlayBounds,
        ...(parsed.overlayBounds || {}),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: GlassSettings): void {
  try {
    // Avoid exceeding localStorage limits if custom backdrop data URL is large
    const safeToPersist: GlassSettings = {
      ...settings,
      customBackdropDataUrl:
        settings.customBackdropDataUrl && settings.customBackdropDataUrl.length < 1_500_000
          ? settings.customBackdropDataUrl
          : null,
    };
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(safeToPersist));
  } catch {
    // Ignore quota errors
  }
}

export function loadOpenTabIds(notes: Note[]): string[] {
  try {
    const raw = localStorage.getItem(TABS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(
          (id): id is string =>
            typeof id === 'string' && notes.some((n) => n.id === id)
        );
        if (valid.length > 0) return valid;
      }
    }
  } catch {
    // Fallback below
  }
  return notes.slice(0, 3).map((n) => n.id);
}

export function saveOpenTabIds(tabIds: string[]): void {
  try {
    localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(tabIds));
  } catch {
    // Ignore
  }
}

export function loadStickyWindows(notes: Note[]): StickyWindowState[] {
  try {
    const raw = localStorage.getItem(STICKIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StickyWindowState =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.noteId === 'string' &&
        notes.some((n) => n.id === item.noteId)
    );
  } catch {
    return [];
  }
}

export function saveStickyWindows(stickies: StickyWindowState[]): void {
  try {
    localStorage.setItem(STICKIES_STORAGE_KEY, JSON.stringify(stickies));
  } catch {
    // Ignore
  }
}

export function createNewNote(partial?: Partial<Pick<Note, 'title' | 'content' | 'pinned'>>): Note {
  const now = Date.now();
  return {
    id: `note-${now}-${Math.random().toString(36).slice(2, 8)}`,
    title: partial?.title ?? 'Untitled Note',
    content: partial?.content ?? '',
    pinned: partial?.pinned ?? false,
    createdAt: now,
    updatedAt: now,
  };
}

export function slugifyFilename(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || 'glasspad-note';
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportNoteAsMarkdown(note: Note): void {
  const hasHeading = note.content.trim().startsWith('# ');
  const body = hasHeading ? note.content : `# ${note.title || 'Untitled Note'}\n\n${note.content}`;
  triggerFileDownload(`${slugifyFilename(note.title)}.md`, body, 'text/markdown;charset=utf-8');
}

export function exportNoteAsText(note: Note): void {
  const body = `${note.title || 'Untitled Note'}\n\n${note.content}`;
  triggerFileDownload(`${slugifyFilename(note.title)}.txt`, body, 'text/plain;charset=utf-8');
}

export function exportWorkspaceAsJson(notes: Note[]): void {
  const payload = {
    app: 'Glasspad',
    version: 1,
    exportedAt: new Date().toISOString(),
    notes,
  };
  const dateStamp = new Date().toISOString().slice(0, 10);
  triggerFileDownload(
    `glasspad-backup-${dateStamp}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8'
  );
}

export interface ImportResult {
  importedNotes: Note[];
  skipped: number;
}

export async function parseImportedFiles(files: FileList | File[]): Promise<ImportResult> {
  const importedNotes: Note[] = [];
  let skipped = 0;

  for (const file of Array.from(files)) {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    try {
      const text = await file.text();
      if (ext === 'json') {
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.notes) ? parsed.notes : null;
        if (!list) {
          skipped += 1;
          continue;
        }
        for (const item of list) {
          if (item && typeof item.content === 'string') {
            importedNotes.push(
              createNewNote({
                title: typeof item.title === 'string' && item.title.trim() ? item.title : 'Imported Note',
                content: item.content,
                pinned: Boolean(item.pinned),
              })
            );
          }
        }
      } else if (ext === 'md' || ext === 'markdown' || ext === 'txt') {
        const baseName = file.name.replace(/\.(md|markdown|txt)$/i, '').trim();
        const headingMatch = text.match(/^#\s+(.+)$/m);
        const title = headingMatch?.[1]?.trim() || baseName || 'Imported Note';
        importedNotes.push(
          createNewNote({
            title,
            content: text,
          })
        );
      } else {
        skipped += 1;
      }
    } catch {
      skipped += 1;
    }
  }

  return { importedNotes, skipped };
}
