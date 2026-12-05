import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AUTOSAVE_DELAY_MS,
  AutosaveController,
  findTaskCheckboxMatch,
  toggleTaskCheckboxInLine,
} from "../src/editor";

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
