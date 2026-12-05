import { history, undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AUTOSAVE_DELAY_MS,
  AutosaveController,
  createRemoteSyncTransaction,
  findTaskCheckboxMatch,
  RETRY_DELAYS_MS,
  toggleTaskCheckboxInLine,
  type AutosaveStatus,
} from "../src/editor";

function createDeferred() {
  let resolve!: () => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("AutosaveController", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces saves by 300 ms and resets the timer on new keystrokes", async () => {
    vi.useFakeTimers();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const controller = new AutosaveController(onSave);

    controller.schedule("note-1", "H");
    vi.advanceTimersByTime(200);
    expect(onSave).not.toHaveBeenCalled();

    controller.schedule("note-1", "Hello");
    vi.advanceTimersByTime(299);
    expect(onSave).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("note-1", "Hello");
    expect(controller.hasPending()).toBe(false);
  });

  it("flushes immediately on blur, tab switch, or close without double-saving", async () => {
    vi.useFakeTimers();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const controller = new AutosaveController(onSave);

    controller.schedule("note-1", "Draft text");
    expect(controller.hasPending("note-1")).toBe(true);

    await controller.flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("note-1", "Draft text");
    expect(controller.hasPending()).toBe(false);

    // Advancing past the original 300 ms window must not trigger a second save.
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("keeps at most one save in flight per note and ensures newest text wins", async () => {
    vi.useFakeTimers();
    const firstSave = createDeferred();
    const secondSave = createDeferred();
    let inFlightCount = 0;
    let maxConcurrent = 0;
    const savedBodies: string[] = [];

    const onSave = vi.fn(async (_noteId: string, body: string) => {
      inFlightCount += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlightCount);
      savedBodies.push(body);
      try {
        if (savedBodies.length === 1) {
          await firstSave.promise;
        } else {
          await secondSave.promise;
        }
      } finally {
        inFlightCount -= 1;
      }
    });

    const controller = new AutosaveController(onSave);

    controller.schedule("note-1", "v1");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(savedBodies).toEqual(["v1"]);

    // Newer edits arrive while v1 is still saving; v2 should be superseded by v3.
    controller.schedule("note-1", "v2");
    controller.schedule("note-1", "v3");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);

    // Must NOT overlap with the still-in-flight v1 save.
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(controller.hasPending("note-1")).toBe(true);

    const flushPromise = controller.flush();
    firstSave.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(onSave).toHaveBeenCalledTimes(2);
    expect(savedBodies).toEqual(["v1", "v3"]);
    expect(maxConcurrent).toBe(1);

    secondSave.resolve();
    await flushPromise;
    expect(controller.hasPending("note-1")).toBe(false);
  });

  it("reports error status, keeps note dirty, and retries after 1 s, 2 s, 5 s", async () => {
    vi.useFakeTimers();
    const statuses: AutosaveStatus[] = [];
    let attempt = 0;

    const onSave = vi.fn(async () => {
      attempt += 1;
      if (attempt < 4) {
        throw new Error("Database busy");
      }
    });

    const controller = new AutosaveController(onSave, {
      onStatusChange: (_id, status) => {
        statuses.push(status);
      },
    });

    controller.schedule("note-1", "Important edit");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual(["saving", "error"]);
    expect(controller.hasPending("note-1")).toBe(true);

    // Retry 1 after 1 s
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0]! - 1);
    expect(onSave).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(statuses.at(-1)).toBe("error");

    // Retry 2 after 2 s
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[1]! - 1);
    expect(onSave).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(onSave).toHaveBeenCalledTimes(3);
    expect(statuses.at(-1)).toBe("error");

    // Retry 3 after 5 s succeeds
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[2]! - 1);
    expect(onSave).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(onSave).toHaveBeenCalledTimes(4);
    expect(statuses.at(-1)).toBe("saved");
    expect(controller.hasPending("note-1")).toBe(false);
  });

  it("cancels pending saves cleanly", async () => {
    vi.useFakeTimers();
    const onSave = vi.fn().mockResolvedValue(undefined);
    const controller = new AutosaveController(onSave);

    controller.schedule("note-1", "Soon deleted");
    controller.cancel("note-1");

    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("remote sync history isolation", () => {
  it("applies remote updates without adding them to Undo history", () => {
    let state = EditorState.create({
      doc: "Initial",
      extensions: [history()],
    });

    // Apply a remote update from another window.
    state = state.update(
      createRemoteSyncTransaction(state.doc.length, "Edited in window 2"),
    ).state;
    expect(state.doc.toString()).toBe("Edited in window 2");

    // Triggering Undo must not revert the remote edit.
    const didUndo = undo({
      state,
      dispatch: (tr) => {
        state = tr.state;
      },
    });
    expect(didUndo).toBe(false);
    expect(state.doc.toString()).toBe("Edited in window 2");
  });
});

describe("task checkbox text transforms", () => {
  it("toggles unchecked and checked Markdown task lines", () => {
    expect(toggleTaskCheckboxInLine("- [ ] Buy milk")).toBe("- [x] Buy milk");
    expect(toggleTaskCheckboxInLine("- [x] Buy milk")).toBe("- [ ] Buy milk");
    expect(toggleTaskCheckboxInLine("  * [X] Nested done")).toBe(
      "  * [ ] Nested done",
    );
    expect(toggleTaskCheckboxInLine("+ [ ] Plus list task")).toBe(
      "+ [x] Plus list task",
    );
  });

  it("returns null for lines without a task checkbox", () => {
    expect(toggleTaskCheckboxInLine("Plain paragraph")).toBeNull();
    expect(toggleTaskCheckboxInLine("- Regular bullet")).toBeNull();
    expect(toggleTaskCheckboxInLine("- [?] Invalid state")).toBeNull();
    expect(findTaskCheckboxMatch("Not a task")).toBeNull();
  });
});
