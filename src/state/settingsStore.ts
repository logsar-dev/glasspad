import { create } from "zustand";
import {
  DEFAULT_BACKDROP_SETTINGS,
  normalizeBackdropSettings,
  type BackdropSettings,
} from "../backdrops";
import { isGlassStrength, type GlassStrength } from "../theme/tokens";
import * as api from "./api";
import type { HotkeyConfig } from "./types";

export const WORKSPACE_KEY_SETTINGS = "settings";

export const MIN_SURFACE_OPACITY = 0.3;
export const MAX_SURFACE_OPACITY = 0.98;
export const DEFAULT_SURFACE_OPACITY = 0.3;

export const MIN_TEXT_SIZE = 12;
export const MAX_TEXT_SIZE = 24;
export const DEFAULT_TEXT_SIZE = 15;

export const TEXT_SHADOW_AUTO_THRESHOLD = 0.5;

export const MIN_PANE_WIDTH_FRACTION = 0.35;
export const MIN_PANE_HEIGHT_FRACTION = 0.35;

export type ThemeMode = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";
export type LayoutMode = "centered" | "floating";
export type ResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export interface PaneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const DEFAULT_HOTKEYS: HotkeyConfig = {
  newQuickNote: "Control+Alt+KeyN",
  toggleStickies: "Control+Alt+KeyS",
};

export interface AppSettings {
  theme: ThemeMode;
  surfaceOpacity: number;
  glassStrength: GlassStrength;
  textSize: number;
  layout: LayoutMode;
  /** `null` = automatic (enabled below 50% surface opacity); boolean = explicit override. */
  textShadow: boolean | null;
  paneRect: PaneRect;
  hideDockIcon: boolean;
  hideFromScreenSharing: boolean;
  hotkeys: HotkeyConfig;
  backdrop: BackdropSettings;
}

export const DEFAULT_PANE_RECT: PaneRect = {
  x: 0.06,
  y: 0.06,
  w: 0.88,
  h: 0.88,
};

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  surfaceOpacity: DEFAULT_SURFACE_OPACITY,
  glassStrength: "off",
  textSize: DEFAULT_TEXT_SIZE,
  layout: "centered",
  textShadow: null,
  paneRect: DEFAULT_PANE_RECT,
  hideDockIcon: false,
  hideFromScreenSharing: false,
  hotkeys: DEFAULT_HOTKEYS,
  backdrop: DEFAULT_BACKDROP_SETTINGS,
};

export function formatHotkeyForDisplay(
  hotkey: string,
  isMacOS: boolean,
): string {
  return hotkey
    .split("+")
    .map((part) => {
      const trimmed = part.trim();
      const lower = trimmed.toLowerCase();
      if (lower === "control" || lower === "ctrl") {
        return "Ctrl";
      }
      if (lower === "alt" || lower === "option") {
        return isMacOS ? "Option" : "Alt";
      }
      if (lower === "shift") {
        return "Shift";
      }
      if (lower === "super" || lower === "meta" || lower === "cmd") {
        return isMacOS ? "Cmd" : "Win";
      }
      if (trimmed.startsWith("Key") && trimmed.length === 4) {
        return trimmed.slice(3).toUpperCase();
      }
      if (trimmed.startsWith("Digit") && trimmed.length === 6) {
        return trimmed.slice(5);
      }
      return trimmed;
    })
    .join("+");
}

function roundFraction(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function clampSurfaceOpacity(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_SURFACE_OPACITY;
  }
  const clamped = Math.min(
    MAX_SURFACE_OPACITY,
    Math.max(MIN_SURFACE_OPACITY, value),
  );
  return Math.round(clamped * 100) / 100;
}

export function clampTextSize(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_TEXT_SIZE;
  }
  return Math.min(MAX_TEXT_SIZE, Math.max(MIN_TEXT_SIZE, Math.round(value)));
}

export function clampPaneRect(rect: Partial<PaneRect>): PaneRect {
  const rawW =
    typeof rect.w === "number" && Number.isFinite(rect.w)
      ? rect.w
      : DEFAULT_PANE_RECT.w;
  const rawH =
    typeof rect.h === "number" && Number.isFinite(rect.h)
      ? rect.h
      : DEFAULT_PANE_RECT.h;
  const rawX =
    typeof rect.x === "number" && Number.isFinite(rect.x)
      ? rect.x
      : DEFAULT_PANE_RECT.x;
  const rawY =
    typeof rect.y === "number" && Number.isFinite(rect.y)
      ? rect.y
      : DEFAULT_PANE_RECT.y;

  const w = roundFraction(Math.min(1, Math.max(MIN_PANE_WIDTH_FRACTION, rawW)));
  const h = roundFraction(
    Math.min(1, Math.max(MIN_PANE_HEIGHT_FRACTION, rawH)),
  );
  const x = roundFraction(Math.min(1 - w, Math.max(0, rawX)));
  const y = roundFraction(Math.min(1 - h, Math.max(0, rawY)));

  return { x, y, w, h };
}

export function dragPaneRect(
  rect: PaneRect,
  deltaXFraction: number,
  deltaYFraction: number,
): PaneRect {
  return clampPaneRect({
    x: rect.x + deltaXFraction,
    y: rect.y + deltaYFraction,
    w: rect.w,
    h: rect.h,
  });
}

export function resizePaneRect(
  rect: PaneRect,
  handle: ResizeHandle,
  deltaXFraction: number,
  deltaYFraction: number,
): PaneRect {
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.w;
  let bottom = rect.y + rect.h;

  if (handle.includes("e")) {
    right = Math.min(
      1,
      Math.max(left + MIN_PANE_WIDTH_FRACTION, right + deltaXFraction),
    );
  }
  if (handle.includes("w")) {
    left = Math.max(
      0,
      Math.min(right - MIN_PANE_WIDTH_FRACTION, left + deltaXFraction),
    );
  }
  if (handle.includes("s")) {
    bottom = Math.min(
      1,
      Math.max(top + MIN_PANE_HEIGHT_FRACTION, bottom + deltaYFraction),
    );
  }
  if (handle.includes("n")) {
    top = Math.max(
      0,
      Math.min(bottom - MIN_PANE_HEIGHT_FRACTION, top + deltaYFraction),
    );
  }

  return clampPaneRect({
    x: left,
    y: top,
    w: right - left,
    h: bottom - top,
  });
}

export function paneRectToPixels(
  rect: PaneRect,
  containerWidth: number,
  containerHeight: number,
): PixelRect {
  const safeW = Math.max(1, containerWidth);
  const safeH = Math.max(1, containerHeight);
  return {
    x: Math.round(rect.x * safeW),
    y: Math.round(rect.y * safeH),
    w: Math.round(rect.w * safeW),
    h: Math.round(rect.h * safeH),
  };
}

export function pixelsToPaneRect(
  pixels: PixelRect,
  containerWidth: number,
  containerHeight: number,
): PaneRect {
  const safeW = Math.max(1, containerWidth);
  const safeH = Math.max(1, containerHeight);
  return clampPaneRect({
    x: pixels.x / safeW,
    y: pixels.y / safeH,
    w: pixels.w / safeW,
    h: pixels.h / safeH,
  });
}

export function resolveEffectiveTheme(
  theme: ThemeMode,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (theme === "system") {
    return systemPrefersDark ? "dark" : "light";
  }
  return theme;
}

export function resolveTextShadow(
  settings: Pick<AppSettings, "surfaceOpacity" | "textShadow">,
): boolean {
  if (settings.textShadow !== null) {
    return settings.textShadow;
  }
  return settings.surfaceOpacity < TEXT_SHADOW_AUTO_THRESHOLD;
}

function isThemeMode(value: unknown): value is ThemeMode {
  return value === "dark" || value === "light" || value === "system";
}

function isLayoutMode(value: unknown): value is LayoutMode {
  return value === "centered" || value === "floating";
}

export function normalizeSettings(raw: unknown): AppSettings {
  if (raw === null || typeof raw !== "object") {
    return {
      ...DEFAULT_SETTINGS,
      paneRect: { ...DEFAULT_PANE_RECT },
      hotkeys: { ...DEFAULT_HOTKEYS },
      backdrop: { ...DEFAULT_BACKDROP_SETTINGS },
    };
  }

  const obj = raw as Record<string, unknown>;
  const theme = isThemeMode(obj.theme) ? obj.theme : DEFAULT_SETTINGS.theme;
  const surfaceOpacity =
    typeof obj.surfaceOpacity === "number"
      ? clampSurfaceOpacity(obj.surfaceOpacity)
      : DEFAULT_SETTINGS.surfaceOpacity;
  const glassStrength =
    typeof obj.glassStrength === "string" && isGlassStrength(obj.glassStrength)
      ? obj.glassStrength
      : DEFAULT_SETTINGS.glassStrength;
  const textSize =
    typeof obj.textSize === "number"
      ? clampTextSize(obj.textSize)
      : DEFAULT_SETTINGS.textSize;
  const layout = isLayoutMode(obj.layout)
    ? obj.layout
    : DEFAULT_SETTINGS.layout;
  const textShadow =
    typeof obj.textShadow === "boolean" || obj.textShadow === null
      ? obj.textShadow
      : DEFAULT_SETTINGS.textShadow;
  const paneRect =
    obj.paneRect !== null && typeof obj.paneRect === "object"
      ? clampPaneRect(obj.paneRect as Partial<PaneRect>)
      : { ...DEFAULT_PANE_RECT };
  const hideDockIcon =
    typeof obj.hideDockIcon === "boolean"
      ? obj.hideDockIcon
      : DEFAULT_SETTINGS.hideDockIcon;
  const hideFromScreenSharing =
    typeof obj.hideFromScreenSharing === "boolean"
      ? obj.hideFromScreenSharing
      : DEFAULT_SETTINGS.hideFromScreenSharing;

  const rawHotkeys =
    obj.hotkeys !== null && typeof obj.hotkeys === "object"
      ? (obj.hotkeys as Record<string, unknown>)
      : null;
  const hotkeys: HotkeyConfig = {
    newQuickNote:
      typeof rawHotkeys?.newQuickNote === "string" &&
      rawHotkeys.newQuickNote.trim().length > 0
        ? rawHotkeys.newQuickNote.trim()
        : DEFAULT_HOTKEYS.newQuickNote,
    toggleStickies:
      typeof rawHotkeys?.toggleStickies === "string" &&
      rawHotkeys.toggleStickies.trim().length > 0
        ? rawHotkeys.toggleStickies.trim()
        : DEFAULT_HOTKEYS.toggleStickies,
  };

  const backdrop = normalizeBackdropSettings(obj.backdrop);

  return {
    theme,
    surfaceOpacity,
    glassStrength,
    textSize,
    layout,
    textShadow,
    paneRect,
    hideDockIcon,
    hideFromScreenSharing,
    hotkeys,
    backdrop,
  };
}

export function getSystemPrefersDark(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return true;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applySettingsToDocument(
  settings: AppSettings,
  systemPrefersDark: boolean = getSystemPrefersDark(),
): void {
  if (typeof document === "undefined") {
    return;
  }

  const root = document.documentElement;
  const resolvedTheme = resolveEffectiveTheme(
    settings.theme,
    systemPrefersDark,
  );
  const textShadowOn = resolveTextShadow(settings);
  const elevatedOpacity = Math.min(
    MAX_SURFACE_OPACITY,
    Math.round((settings.surfaceOpacity + 0.14) * 100) / 100,
  );

  root.dataset.theme = resolvedTheme;
  root.dataset.textShadow = textShadowOn ? "on" : "off";
  root.style.setProperty("--surface-opacity", String(settings.surfaceOpacity));
  root.style.setProperty("--surface-elevated-opacity", String(elevatedOpacity));
  root.style.setProperty("--editor-font-size", `${settings.textSize}px`);
}

function applyNativeGlass(strength: GlassStrength): void {
  void api.setGlassStrength(strength).catch(() => {
    // Native glass is cosmetic; keep rendering the CSS tint layer if unavailable.
  });
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface SettingsStoreState {
  settings: AppSettings;
  hydrated: boolean;
  error: string | null;

  hydrate: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  resetDefaults: () => Promise<void>;
  handleSettingsChanged: () => Promise<void>;
}

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  settings: {
    ...DEFAULT_SETTINGS,
    paneRect: { ...DEFAULT_PANE_RECT },
    hotkeys: { ...DEFAULT_HOTKEYS },
    backdrop: { ...DEFAULT_BACKDROP_SETTINGS },
  },
  hydrated: false,
  error: null,

  hydrate: async () => {
    try {
      const raw = await api.getWorkspace(WORKSPACE_KEY_SETTINGS);
      const settings = normalizeSettings(raw);
      applySettingsToDocument(settings);
      applyNativeGlass(settings.glassStrength);
      set({ settings, hydrated: true, error: null });
    } catch (error) {
      const fallback = normalizeSettings(null);
      applySettingsToDocument(fallback);
      set({
        settings: fallback,
        hydrated: true,
        error: toErrorMessage(error),
      });
    }
  },

  updateSettings: async (patch) => {
    const prev = get().settings;
    const next = normalizeSettings({ ...prev, ...patch });
    applySettingsToDocument(next);
    if (next.glassStrength !== prev.glassStrength) {
      applyNativeGlass(next.glassStrength);
    }
    if (next.hideDockIcon !== prev.hideDockIcon) {
      void api.setDockIconHidden(next.hideDockIcon).catch(() => {});
    }
    if (next.hideFromScreenSharing !== prev.hideFromScreenSharing) {
      void api.setContentProtection(next.hideFromScreenSharing).catch(() => {});
    }
    set({ settings: next, error: null });

    try {
      await api.setWorkspace(WORKSPACE_KEY_SETTINGS, next);
    } catch (error) {
      set({ error: toErrorMessage(error) });
    }
  },

  resetDefaults: async () => {
    const next: AppSettings = {
      ...DEFAULT_SETTINGS,
      paneRect: { ...DEFAULT_PANE_RECT },
      hotkeys: { ...DEFAULT_HOTKEYS },
      backdrop: { ...DEFAULT_BACKDROP_SETTINGS },
    };
    applySettingsToDocument(next);
    applyNativeGlass(next.glassStrength);
    void api.setDockIconHidden(next.hideDockIcon).catch(() => {});
    void api.setContentProtection(next.hideFromScreenSharing).catch(() => {});
    void api.updateGlobalHotkeys(next.hotkeys).catch(() => {});
    set({ settings: next, error: null });

    try {
      await api.setWorkspace(WORKSPACE_KEY_SETTINGS, next);
    } catch (error) {
      set({ error: toErrorMessage(error) });
    }
  },

  handleSettingsChanged: async () => {
    try {
      const prev = get().settings;
      const raw = await api.getWorkspace(WORKSPACE_KEY_SETTINGS);
      const next = normalizeSettings(raw);
      applySettingsToDocument(next);
      if (next.glassStrength !== prev.glassStrength) {
        applyNativeGlass(next.glassStrength);
      }
      set({ settings: next, error: null });
    } catch (error) {
      set({ error: toErrorMessage(error) });
    }
  },
}));
