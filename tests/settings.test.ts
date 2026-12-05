import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BACKDROP_SETTINGS } from "../src/backdrops";
import {
  clampPaneRect,
  clampSurfaceOpacity,
  clampTextSize,
  DEFAULT_HOTKEYS,
  DEFAULT_PANE_RECT,
  DEFAULT_SETTINGS,
  dragPaneRect,
  formatHotkeyForDisplay,
  MAX_SURFACE_OPACITY,
  MAX_TEXT_SIZE,
  MIN_PANE_HEIGHT_FRACTION,
  MIN_PANE_WIDTH_FRACTION,
  MIN_SURFACE_OPACITY,
  MIN_TEXT_SIZE,
  normalizeSettings,
  paneRectToPixels,
  pixelsToPaneRect,
  resizePaneRect,
  resolveEffectiveTheme,
  resolveTextShadow,
  useSettingsStore,
  WORKSPACE_KEY_SETTINGS,
} from "../src/state";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

import { invoke } from "@tauri-apps/api/core";

const mockInvoke = vi.mocked(invoke);

describe("settings defaults and clamping", () => {
  it("uses Clear glass (off), 30% surface opacity, 15px text, and centered layout by default", () => {
    expect(DEFAULT_SETTINGS.theme).toBe("dark");
    expect(DEFAULT_SETTINGS.surfaceOpacity).toBe(0.3);
    expect(DEFAULT_SETTINGS.glassStrength).toBe("off");
    expect(DEFAULT_SETTINGS.textSize).toBe(15);
    expect(DEFAULT_SETTINGS.layout).toBe("centered");
    expect(DEFAULT_SETTINGS.textShadow).toBeNull();
    expect(DEFAULT_SETTINGS.paneRect).toEqual(DEFAULT_PANE_RECT);
  });

  it("clamps surface opacity to 0.30-0.98 in 0.01 steps", () => {
    expect(clampSurfaceOpacity(0)).toBe(MIN_SURFACE_OPACITY);
    expect(clampSurfaceOpacity(0.29)).toBe(MIN_SURFACE_OPACITY);
    expect(clampSurfaceOpacity(0.3)).toBe(0.3);
    expect(clampSurfaceOpacity(0.556)).toBe(0.56);
    expect(clampSurfaceOpacity(0.98)).toBe(MAX_SURFACE_OPACITY);
    expect(clampSurfaceOpacity(1.4)).toBe(MAX_SURFACE_OPACITY);
    expect(clampSurfaceOpacity(Number.NaN)).toBe(
      DEFAULT_SETTINGS.surfaceOpacity,
    );
  });

  it("clamps text size to 12-24 px integers", () => {
    expect(clampTextSize(4)).toBe(MIN_TEXT_SIZE);
    expect(clampTextSize(12)).toBe(12);
    expect(clampTextSize(16.6)).toBe(17);
    expect(clampTextSize(24)).toBe(24);
    expect(clampTextSize(48)).toBe(MAX_TEXT_SIZE);
    expect(clampTextSize(Number.POSITIVE_INFINITY)).toBe(
      DEFAULT_SETTINGS.textSize,
    );
  });

  it("resolves theme mode and auto text shadow threshold below 50% opacity", () => {
    expect(resolveEffectiveTheme("dark", false)).toBe("dark");
    expect(resolveEffectiveTheme("light", true)).toBe("light");
    expect(resolveEffectiveTheme("system", true)).toBe("dark");
    expect(resolveEffectiveTheme("system", false)).toBe("light");

    expect(resolveTextShadow({ surfaceOpacity: 0.3, textShadow: null })).toBe(
      true,
    );
    expect(resolveTextShadow({ surfaceOpacity: 0.49, textShadow: null })).toBe(
      true,
    );
    expect(resolveTextShadow({ surfaceOpacity: 0.5, textShadow: null })).toBe(
      false,
    );
    expect(resolveTextShadow({ surfaceOpacity: 0.3, textShadow: false })).toBe(
      false,
    );
    expect(resolveTextShadow({ surfaceOpacity: 0.95, textShadow: true })).toBe(
      true,
    );
  });

  it("normalizes partial or invalid persisted settings safely", () => {
    expect(
      normalizeSettings({
        theme: "light",
        surfaceOpacity: 2.0,
        glassStrength: "heavy",
        textSize: 99,
        layout: "floating",
        textShadow: false,
      }),
    ).toEqual({
      theme: "light",
      surfaceOpacity: 0.98,
      glassStrength: "heavy",
      textSize: 24,
      layout: "floating",
      textShadow: false,
      paneRect: DEFAULT_PANE_RECT,
      hideDockIcon: false,
      hideFromScreenSharing: false,
      hotkeys: DEFAULT_HOTKEYS,
      backdrop: DEFAULT_BACKDROP_SETTINGS,
    });

    expect(
      normalizeSettings({
        theme: "neon",
        glassStrength: "ultra",
        layout: "unknown",
      }),
    ).toEqual(DEFAULT_SETTINGS);
  });

  it("formats global hotkeys cleanly for macOS and Windows", () => {
    expect(formatHotkeyForDisplay("Control+Alt+KeyN", true)).toBe(
      "Ctrl+Option+N",
    );
    expect(formatHotkeyForDisplay("Control+Alt+KeyN", false)).toBe(
      "Ctrl+Alt+N",
    );
    expect(formatHotkeyForDisplay("Super+Shift+Digit5", true)).toBe(
      "Cmd+Shift+5",
    );
    expect(formatHotkeyForDisplay("Super+Shift+Digit5", false)).toBe(
      "Win+Shift+5",
    );
  });
});

describe("paneRect fraction math", () => {
  it("clamps pane size to minimum fractions and keeps pane inside [0, 1]", () => {
    expect(clampPaneRect({ x: -0.2, y: -0.1, w: 0.1, h: 0.2 })).toEqual({
      x: 0,
      y: 0,
      w: MIN_PANE_WIDTH_FRACTION,
      h: MIN_PANE_HEIGHT_FRACTION,
    });

    expect(clampPaneRect({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 })).toEqual({
      x: 0.5,
      y: 0.5,
      w: 0.5,
      h: 0.5,
    });
  });

  it("drags and resizes pane within window bounds", () => {
    const start = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 };

    expect(dragPaneRect(start, 0.4, -0.5)).toEqual({
      x: 0.5,
      y: 0,
      w: 0.5,
      h: 0.5,
    });

    expect(resizePaneRect(start, "se", 0.2, 0.1)).toEqual({
      x: 0.2,
      y: 0.2,
      w: 0.7,
      h: 0.6,
    });

    // Shrinking from north-west stops at minimum fraction while preserving right/bottom edges.
    expect(resizePaneRect(start, "nw", 0.5, 0.5)).toEqual({
      x: 0.35,
      y: 0.35,
      w: MIN_PANE_WIDTH_FRACTION,
      h: MIN_PANE_HEIGHT_FRACTION,
    });
  });

  it("converts between fractional paneRect and pixel coordinates", () => {
    const rect = { x: 0.1, y: 0.2, w: 0.6, h: 0.5 };
    const pixels = paneRectToPixels(rect, 1000, 800);
    expect(pixels).toEqual({ x: 100, y: 160, w: 600, h: 400 });
    expect(pixelsToPaneRect(pixels, 1000, 800)).toEqual(rect);
  });
});

describe("useSettingsStore synchronization", () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    mockInvoke.mockResolvedValue(undefined);
    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, paneRect: { ...DEFAULT_PANE_RECT } },
      hydrated: false,
      error: null,
    });
  });

  it("persists updates and applies native glass when glassStrength changes", async () => {
    await useSettingsStore
      .getState()
      .updateSettings({ glassStrength: "medium", surfaceOpacity: 0.65 });

    expect(useSettingsStore.getState().settings.glassStrength).toBe("medium");
    expect(useSettingsStore.getState().settings.surfaceOpacity).toBe(0.65);
    expect(mockInvoke).toHaveBeenCalledWith("set_glass_strength", {
      strength: "medium",
    });
    expect(mockInvoke).toHaveBeenCalledWith("set_workspace", {
      key: WORKSPACE_KEY_SETTINGS,
      value: expect.objectContaining({
        glassStrength: "medium",
        surfaceOpacity: 0.65,
      }),
    });
  });

  it("reloads settings and updates glass when workspace:changed fires", async () => {
    mockInvoke.mockResolvedValueOnce({
      theme: "light",
      surfaceOpacity: 0.8,
      glassStrength: "light",
      textSize: 18,
      layout: "floating",
    });

    await useSettingsStore.getState().handleSettingsChanged();

    expect(useSettingsStore.getState().settings.theme).toBe("light");
    expect(useSettingsStore.getState().settings.textSize).toBe(18);
    expect(mockInvoke).toHaveBeenCalledWith("set_glass_strength", {
      strength: "light",
    });
  });

  it("triggers Dock visibility and screen-sharing commands when toggled", async () => {
    await useSettingsStore.getState().updateSettings({
      hideDockIcon: true,
      hideFromScreenSharing: true,
    });

    expect(mockInvoke).toHaveBeenCalledWith("set_dock_icon_hidden", {
      hidden: true,
    });
    expect(mockInvoke).toHaveBeenCalledWith("set_content_protection", {
      enabled: true,
    });
  });
});
