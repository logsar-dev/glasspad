export const AUTOSAVE_DELAY_MS = 300;
export const RETRY_DELAYS_MS: readonly number[] = [1000, 2000, 5000];

export type AutosaveStatus = "saving" | "saved" | "error";
export type SaveHandler = (
  noteId: string,
  body: string,
) => Promise<void> | void;
export type StatusChangeHandler = (
  noteId: string,
  status: AutosaveStatus,
) => void;

export interface AutosaveOptions {
  delayMs?: number;
  retryDelaysMs?: readonly number[];
  onStatusChange?: StatusChangeHandler;
}

interface NoteSlot {
  pendingBody: string | null;
  inFlight: Promise<void> | null;
  debounceTimer: ReturnType<typeof setTimeout> | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  retryAttempt: number;
  failed: boolean;
}

function createSlot(): NoteSlot {
  return {
    pendingBody: null,
    inFlight: null,
    debounceTimer: null,
    retryTimer: null,
    retryAttempt: 0,
    failed: false,
  };
}

/**
 * Debounces note saves by `delayMs` (300 ms by default), guarantees at most one
 * in-flight save per note so newest text always wins, and retries failed saves
 * with backoff (1 s, 2 s, 5 s).
 */
export class AutosaveController {
  private readonly onSave: SaveHandler;
  private readonly delayMs: number;
  private readonly retryDelaysMs: readonly number[];
  private readonly onStatusChange?: StatusChangeHandler;
  private readonly slots = new Map<string, NoteSlot>();

  constructor(
    onSave: SaveHandler,
    delayMsOrOptions: number | AutosaveOptions = AUTOSAVE_DELAY_MS,
  ) {
    this.onSave = onSave;
    if (typeof delayMsOrOptions === "number") {
      this.delayMs = delayMsOrOptions;
      this.retryDelaysMs = RETRY_DELAYS_MS;
    } else {
      this.delayMs = delayMsOrOptions.delayMs ?? AUTOSAVE_DELAY_MS;
      this.retryDelaysMs = delayMsOrOptions.retryDelaysMs ?? RETRY_DELAYS_MS;
      this.onStatusChange = delayMsOrOptions.onStatusChange;
    }
  }

  private getOrCreateSlot(noteId: string): NoteSlot {
    let slot = this.slots.get(noteId);
    if (!slot) {
      slot = createSlot();
      this.slots.set(noteId, slot);
    }
    return slot;
  }

  private clearTimers(slot: NoteSlot): void {
    if (slot.debounceTimer !== null) {
      clearTimeout(slot.debounceTimer);
      slot.debounceTimer = null;
    }
    if (slot.retryTimer !== null) {
      clearTimeout(slot.retryTimer);
      slot.retryTimer = null;
    }
  }

  schedule(noteId: string, body: string): void {
    const slot = this.getOrCreateSlot(noteId);
    this.clearTimers(slot);
    slot.pendingBody = body;
    slot.retryAttempt = 0;
    slot.failed = false;

    slot.debounceTimer = setTimeout(() => {
      slot.debounceTimer = null;
      void this.drain(noteId);
    }, this.delayMs);
  }

  private drain(noteId: string): Promise<void> {
    const slot = this.slots.get(noteId);
    if (!slot) {
      return Promise.resolve();
    }
    if (slot.inFlight !== null) {
      return slot.inFlight;
    }

    const run = async () => {
      while (slot.pendingBody !== null) {
        this.clearTimers(slot);
        const bodyToSave = slot.pendingBody;
        slot.pendingBody = null;
        slot.failed = false;

        this.onStatusChange?.(noteId, "saving");

        try {
          await this.onSave(noteId, bodyToSave);
          slot.retryAttempt = 0;
          slot.failed = false;
        } catch {
          // Keep the newest unsaved text if nothing newer arrived while saving.
          if (slot.pendingBody === null) {
            slot.pendingBody = bodyToSave;
          }
          slot.failed = true;
          this.onStatusChange?.(noteId, "error");

          const retryDelay = this.retryDelaysMs[slot.retryAttempt];
          if (retryDelay !== undefined) {
            slot.retryAttempt += 1;
            slot.retryTimer = setTimeout(() => {
              slot.retryTimer = null;
              void this.drain(noteId);
            }, retryDelay);
          }
          return;
        }
      }

      if (!slot.failed) {
        this.onStatusChange?.(noteId, "saved");
      }
    };

    const promise = run().finally(() => {
      if (slot.inFlight === promise) {
        slot.inFlight = null;
      }
      // If a newer edit arrived between the loop exit and finally, keep draining.
      if (
        slot.pendingBody !== null &&
        slot.debounceTimer === null &&
        slot.retryTimer === null &&
        !slot.failed
      ) {
        void this.drain(noteId);
      }
    });

    slot.inFlight = promise;
    return promise;
  }

  async flush(noteId?: string): Promise<void> {
    const targetIds =
      noteId !== undefined ? [noteId] : Array.from(this.slots.keys());

    await Promise.all(
      targetIds.map(async (id) => {
        const slot = this.slots.get(id);
        if (!slot) {
          return;
        }
        this.clearTimers(slot);
        if (slot.inFlight !== null) {
          await slot.inFlight;
        }
        if (slot.pendingBody !== null) {
          await this.drain(id);
        }
      }),
    );
  }

  cancel(noteId?: string): void {
    if (noteId !== undefined) {
      const slot = this.slots.get(noteId);
      if (slot) {
        this.clearTimers(slot);
        slot.pendingBody = null;
        slot.failed = false;
        slot.retryAttempt = 0;
      }
      return;
    }

    for (const slot of this.slots.values()) {
      this.clearTimers(slot);
      slot.pendingBody = null;
      slot.failed = false;
      slot.retryAttempt = 0;
    }
  }

  hasPending(noteId?: string): boolean {
    if (noteId !== undefined) {
      const slot = this.slots.get(noteId);
      if (!slot) {
        return false;
      }
      return (
        slot.pendingBody !== null ||
        slot.inFlight !== null ||
        slot.debounceTimer !== null ||
        slot.retryTimer !== null ||
        slot.failed
      );
    }

    for (const id of this.slots.keys()) {
      if (this.hasPending(id)) {
        return true;
      }
    }
    return false;
  }
}
