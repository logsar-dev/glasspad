import { describe, expect, it } from "vitest";
import { formatRelativeTime } from "../src/app/relativeTime";
import {
  matchShortcut,
  primaryModifierLabel,
  type ShortcutKeyEvent,
} from "../src/app/shortcuts";

function keyEvent(
  key: string,
  modifiers: Partial<Omit<ShortcutKeyEvent, "key">> = {},
): ShortcutKeyEvent {
  return {
    key,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...modifiers,
  };
}

describe("shortcut mapping per OS", () => {
  it("maps Cmd shortcuts on macOS and rejects Ctrl for those actions", () => {
    expect(primaryModifierLabel(true)).toBe("Cmd");

    expect(matchShortcut(keyEvent("n", { metaKey: true }), true)).toBe(
      "new-note",
    );
    expect(matchShortcut(keyEvent("w", { metaKey: true }), true)).toBe(
      "close-tab",
    );
    expect(matchShortcut(keyEvent("f", { metaKey: true }), true)).toBe(
      "focus-search",
    );
    expect(
      matchShortcut(keyEvent("P", { metaKey: true, shiftKey: true }), true),
    ).toBe("toggle-pin");
    expect(
      matchShortcut(keyEvent("F", { metaKey: true, shiftKey: true }), true),
    ).toBe("toggle-float");
    expect(
      matchShortcut(keyEvent("S", { metaKey: true, shiftKey: true }), true),
    ).toBe("pop-out-sticky");
    expect(matchShortcut(keyEvent("\\", { metaKey: true }), true)).toBe(
      "toggle-sidebar",
    );
    expect(matchShortcut(keyEvent(",", { metaKey: true }), true)).toBe(
      "open-settings",
    );

    // Ctrl+N on macOS should not trigger new-note.
    expect(matchShortcut(keyEvent("n", { ctrlKey: true }), true)).toBeNull();
  });

  it("maps Ctrl shortcuts on Windows and rejects Meta for those actions", () => {
    expect(primaryModifierLabel(false)).toBe("Ctrl");

    expect(matchShortcut(keyEvent("n", { ctrlKey: true }), false)).toBe(
      "new-note",
    );
    expect(matchShortcut(keyEvent("w", { ctrlKey: true }), false)).toBe(
      "close-tab",
    );
    expect(matchShortcut(keyEvent("f", { ctrlKey: true }), false)).toBe(
      "focus-search",
    );
    expect(
      matchShortcut(keyEvent("p", { ctrlKey: true, shiftKey: true }), false),
    ).toBe("toggle-pin");
    expect(
      matchShortcut(keyEvent("f", { ctrlKey: true, shiftKey: true }), false),
    ).toBe("toggle-float");
    expect(
      matchShortcut(keyEvent("s", { ctrlKey: true, shiftKey: true }), false),
    ).toBe("pop-out-sticky");
    expect(matchShortcut(keyEvent("\\", { ctrlKey: true }), false)).toBe(
      "toggle-sidebar",
    );
    expect(matchShortcut(keyEvent(",", { ctrlKey: true }), false)).toBe(
      "open-settings",
    );

    expect(matchShortcut(keyEvent("n", { metaKey: true }), false)).toBeNull();
  });

  it("maps Ctrl+Tab and Ctrl+Shift+Tab on both macOS and Windows", () => {
    expect(matchShortcut(keyEvent("Tab", { ctrlKey: true }), true)).toBe(
      "next-tab",
    );
    expect(
      matchShortcut(keyEvent("Tab", { ctrlKey: true, shiftKey: true }), true),
    ).toBe("prev-tab");
    expect(matchShortcut(keyEvent("Tab", { ctrlKey: true }), false)).toBe(
      "next-tab",
    );
    expect(
      matchShortcut(keyEvent("Tab", { ctrlKey: true, shiftKey: true }), false),
    ).toBe("prev-tab");
  });

  it("maps Backspace to delete only when a sidebar list note is focused", () => {
    expect(matchShortcut(keyEvent("Backspace"), true, true)).toBe(
      "delete-selected-note",
    );
    expect(matchShortcut(keyEvent("Backspace"), false, true)).toBe(
      "delete-selected-note",
    );
    expect(matchShortcut(keyEvent("Backspace"), true, false)).toBeNull();
  });
});

describe("formatRelativeTime", () => {
  it("formats recent and older timestamps cleanly", () => {
    const now = Date.UTC(2026, 11, 5, 12, 0, 0);
    expect(formatRelativeTime(now - 10_000, now)).toBe("Just now");
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe("5m ago");
    expect(formatRelativeTime(now - 3 * 3_600_000, now)).toBe("3h ago");
    expect(formatRelativeTime(now - 26 * 3_600_000, now)).toBe("Yesterday");
    expect(formatRelativeTime(now - 4 * 86_400_000, now)).toBe("4d ago");
  });
});
