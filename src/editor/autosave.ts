export const AUTOSAVE_DELAY_MS = 300;

export type SaveHandler = (
  noteId: string,
  body: string,
) => Promise<void> | void;

interface PendingSave {
  noteId: string;
  body: string;
}

/**
 * Debounces note saves by `delayMs` (300 ms by default) and supports immediate
 * flushing on blur, tab switch, window close, and app quit.
 */
export class AutosaveController {
  private readonly onSave: SaveHandler;
  private readonly delayMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: PendingSave | null = null;

  constructor(onSave: SaveHandler, delayMs: number = AUTOSAVE_DELAY_MS) {
    this.onSave = onSave;
    this.delayMs = delayMs;
  }

  schedule(noteId: string, body: string): void {
    // If switching notes with an unsaved change on a different note, flush it first.
    if (this.pending !== null && this.pending.noteId !== noteId) {
      void this.flush();
    }

    this.pending = { noteId, body };
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }

    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.delayMs);
  }

  async flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    const next = this.pending;
    if (next === null) {
      return;
    }

    this.pending = null;
    await this.onSave(next.noteId, next.body);
  }

  cancel(noteId?: string): void {
    if (noteId !== undefined && this.pending?.noteId !== noteId) {
      return;
    }
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = null;
  }

  hasPending(noteId?: string): boolean {
    if (this.pending === null) {
      return false;
    }
    return noteId === undefined || this.pending.noteId === noteId;
  }
}
