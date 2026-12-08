import type { StickyRecord, StickyTint } from "../state";
import {
  MAX_SURFACE_OPACITY,
  MIN_SURFACE_OPACITY,
  resolveTextShadow,
} from "../state";

export const STICKY_LABEL_PREFIX = "sticky-";
export const DEFAULT_STICKY_OPACITY = 0.7;
export const DEFAULT_STICKY_TINT: StickyTint = "clear";

export const STICKY_TINT_OPTIONS: readonly {
  value: StickyTint;
  label: string;
  swatch: string;
}[] = [
  { value: "clear", label: "Clear", swatch: "rgba(215, 224, 240, 0.75)" },
  { value: "amber", label: "Amber", swatch: "#f5b942" },
  { value: "sage", label: "Sage", swatch: "#65c98e" },
  { value: "sky", label: "Sky", swatch: "#66b8ff" },
  { value: "rose", label: "Rose", swatch: "#f27ea3" },
];

export function getStickyNoteIdFromLabel(label: string): string | null {
  if (!label.startsWith(STICKY_LABEL_PREFIX)) {
    return null;
  }
  const noteId = label.slice(STICKY_LABEL_PREFIX.length);
  return noteId.length > 0 ? noteId : null;
}

export function normalizeStickyTint(raw: unknown): StickyTint {
  if (
    raw === "clear" ||
    raw === "amber" ||
    raw === "sage" ||
    raw === "sky" ||
    raw === "rose"
  ) {
    return raw;
  }
  return DEFAULT_STICKY_TINT;
}

export function clampStickyOpacity(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_STICKY_OPACITY;
  }
  const clamped = Math.min(
    MAX_SURFACE_OPACITY,
    Math.max(MIN_SURFACE_OPACITY, value),
  );
  return Math.round(clamped * 100) / 100;
}

export function toggleRollUp(sticky: Pick<StickyRecord, "rolledUp">): boolean {
  return !sticky.rolledUp;
}

/**
 * A rolled-up sticky is only as tall as its title bar, so the options menu
 * would open entirely outside the window; expand it first.
 */
export function shouldExpandBeforeMenu(
  sticky: Pick<StickyRecord, "rolledUp">,
  menuOpening: boolean,
): boolean {
  return menuOpening && sticky.rolledUp;
}

/**
 * Applies a sticky window's tint, surface opacity, and text-shadow threshold
 * onto `document.documentElement`, overriding the main window's global opacity
 * while keeping global theme and editor font size intact.
 */
export function applyStickyAppearanceToDocument(
  tint: StickyTint,
  opacity: number,
  textShadowOverride: boolean | null,
): void {
  if (typeof document === "undefined") {
    return;
  }
  const root = document.documentElement;
  const safeTint = normalizeStickyTint(tint);
  const safeOpacity = clampStickyOpacity(opacity);
  const elevatedOpacity = Math.min(
    MAX_SURFACE_OPACITY,
    Math.round((safeOpacity + 0.14) * 100) / 100,
  );
  const shadowOn = resolveTextShadow({
    surfaceOpacity: safeOpacity,
    textShadow: textShadowOverride,
  });

  root.dataset.stickyTint = safeTint;
  root.dataset.textShadow = shadowOn ? "on" : "off";
  root.style.setProperty("--surface-opacity", String(safeOpacity));
  root.style.setProperty("--surface-elevated-opacity", String(elevatedOpacity));
}
