import { describe, expect, it } from "vitest";
import {
  applyStickyAppearanceToDocument,
  clampStickyOpacity,
  DEFAULT_STICKY_OPACITY,
  DEFAULT_STICKY_TINT,
  getStickyNoteIdFromLabel,
  normalizeStickyTint,
  shouldExpandBeforeMenu,
  STICKY_TINT_OPTIONS,
  toggleRollUp,
} from "../src/sticky";

describe("sticky window helpers", () => {
  it("parses note ids from sticky window labels", () => {
    expect(getStickyNoteIdFromLabel("sticky-abc-123")).toBe("abc-123");
    expect(getStickyNoteIdFromLabel("main")).toBeNull();
    expect(getStickyNoteIdFromLabel("sticky-")).toBeNull();
  });

  it("normalizes tints and clamps sticky opacity to 30%-98%", () => {
    expect(STICKY_TINT_OPTIONS.map((o) => o.value)).toEqual([
      "clear",
      "amber",
      "sage",
      "sky",
      "rose",
    ]);

    expect(normalizeStickyTint("amber")).toBe("amber");
    expect(normalizeStickyTint("rose")).toBe("rose");
    expect(normalizeStickyTint("neon")).toBe(DEFAULT_STICKY_TINT);
    expect(normalizeStickyTint(null)).toBe(DEFAULT_STICKY_TINT);

    expect(clampStickyOpacity(0.1)).toBe(0.3);
    expect(clampStickyOpacity(1.2)).toBe(0.98);
    expect(clampStickyOpacity(0.724)).toBe(0.72);
    expect(clampStickyOpacity(Number.NaN)).toBe(DEFAULT_STICKY_OPACITY);
  });

  it("applies tint, opacity, and automatic text shadow to the document root", () => {
    const dataset: Record<string, string> = {};
    const props = new Map<string, string>();

    const originalDocument = globalThis.document;
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        documentElement: {
          dataset,
          style: {
            setProperty: (key: string, value: string) => {
              props.set(key, value);
            },
          },
        },
      },
    });

    try {
      applyStickyAppearanceToDocument("sage", 0.35, null);
      expect(dataset.stickyTint).toBe("sage");
      expect(dataset.textShadow).toBe("on");
      expect(props.get("--surface-opacity")).toBe("0.35");
      expect(props.get("--surface-elevated-opacity")).toBe("0.49");

      applyStickyAppearanceToDocument("sky", 0.85, null);
      expect(dataset.stickyTint).toBe("sky");
      expect(dataset.textShadow).toBe("off");
      expect(props.get("--surface-opacity")).toBe("0.85");
      expect(props.get("--surface-elevated-opacity")).toBe("0.98");

      // Respect explicit text shadow override even at high opacity.
      applyStickyAppearanceToDocument("rose", 0.9, true);
      expect(dataset.stickyTint).toBe("rose");
      expect(dataset.textShadow).toBe("on");
    } finally {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: originalDocument,
      });
    }
  });

  it("toggles roll-up state cleanly", () => {
    expect(toggleRollUp({ rolledUp: false })).toBe(true);
    expect(toggleRollUp({ rolledUp: true })).toBe(false);
  });

  it("expands a rolled-up sticky before opening its options menu", () => {
    expect(shouldExpandBeforeMenu({ rolledUp: true }, true)).toBe(true);
    expect(shouldExpandBeforeMenu({ rolledUp: false }, true)).toBe(false);
    expect(shouldExpandBeforeMenu({ rolledUp: true }, false)).toBe(false);
  });
});
