import { useEffect, useRef, type RefObject } from "react";
import {
  MAX_SURFACE_OPACITY,
  MAX_TEXT_SIZE,
  MIN_SURFACE_OPACITY,
  MIN_TEXT_SIZE,
  resolveTextShadow,
  type AppSettings,
  type LayoutMode,
  type ThemeMode,
} from "../state";
import { GLASS_STRENGTH_OPTIONS } from "../theme/tokens";
import styles from "./SettingsPopover.module.css";

const THEME_OPTIONS: readonly { value: ThemeMode; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "system", label: "System" },
];

const LAYOUT_OPTIONS: readonly { value: LayoutMode; label: string }[] = [
  { value: "centered", label: "Centered" },
  { value: "floating", label: "Floating Pane" },
];

export interface SettingsPopoverProps {
  settings: AppSettings;
  anchorRef: RefObject<HTMLButtonElement | null>;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onResetDefaults: () => void;
  onClose: () => void;
}

export function SettingsPopover({
  settings,
  anchorRef,
  onUpdate,
  onResetDefaults,
  onClose,
}: SettingsPopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (
        popoverRef.current?.contains(target) ||
        anchorRef.current?.contains(target)
      ) {
        return;
      }
      onClose();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [anchorRef, onClose]);

  const opacityPercent = Math.round(settings.surfaceOpacity * 100);
  const effectiveTextShadow = resolveTextShadow(settings);

  return (
    <div
      ref={popoverRef}
      className={styles.popover}
      role="dialog"
      aria-label="Appearance and glass settings"
    >
      <div className={styles.header}>
        <h2 className={styles.heading}>Glass &amp; Settings</h2>
        <button
          type="button"
          className={styles.closeButton}
          aria-label="Close settings"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <div className={styles.section}>
        <span className={styles.label}>Theme</span>
        <div className={styles.segmented} role="radiogroup" aria-label="Theme">
          {THEME_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={settings.theme === option.value}
              className={`${styles.segmentButton} ${
                settings.theme === option.value ? styles.segmentActive : ""
              }`}
              onClick={() => {
                onUpdate({ theme: option.value });
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.section}>
        <div className={styles.labelRow}>
          <label className={styles.label} htmlFor="surface-opacity-slider">
            Surface Opacity
          </label>
          <span className={styles.valueReadout}>{opacityPercent}%</span>
        </div>
        <input
          id="surface-opacity-slider"
          type="range"
          className={styles.slider}
          min={Math.round(MIN_SURFACE_OPACITY * 100)}
          max={Math.round(MAX_SURFACE_OPACITY * 100)}
          step={1}
          value={opacityPercent}
          onChange={(event) => {
            const pct = Number(event.target.value);
            onUpdate({ surfaceOpacity: pct / 100 });
          }}
        />
      </div>

      <div className={styles.section}>
        <span className={styles.label}>Glass Strength</span>
        <div
          className={styles.segmented}
          role="radiogroup"
          aria-label="Glass Strength"
        >
          {GLASS_STRENGTH_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={settings.glassStrength === option.value}
              className={`${styles.segmentButton} ${
                settings.glassStrength === option.value
                  ? styles.segmentActive
                  : ""
              }`}
              onClick={() => {
                onUpdate({ glassStrength: option.value });
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.section}>
        <div className={styles.labelRow}>
          <label className={styles.label} htmlFor="text-size-slider">
            Text Size
          </label>
          <span className={styles.valueReadout}>{settings.textSize} px</span>
        </div>
        <input
          id="text-size-slider"
          type="range"
          className={styles.slider}
          min={MIN_TEXT_SIZE}
          max={MAX_TEXT_SIZE}
          step={1}
          value={settings.textSize}
          onChange={(event) => {
            onUpdate({ textSize: Number(event.target.value) });
          }}
        />
      </div>

      <div className={styles.section}>
        <span className={styles.label}>Layout</span>
        <div className={styles.segmented} role="radiogroup" aria-label="Layout">
          {LAYOUT_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={settings.layout === option.value}
              className={`${styles.segmentButton} ${
                settings.layout === option.value ? styles.segmentActive : ""
              }`}
              onClick={() => {
                onUpdate({ layout: option.value });
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.toggleRow}>
        <div className={styles.toggleInfo}>
          <span className={styles.label}>Text Shadow</span>
          <span className={styles.hint}>
            {settings.textShadow === null
              ? "Auto below 50% opacity"
              : effectiveTextShadow
                ? "Always on"
                : "Always off"}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={effectiveTextShadow}
          aria-label="Toggle text shadow"
          className={`${styles.switch} ${
            effectiveTextShadow ? styles.switchOn : ""
          }`}
          onClick={() => {
            onUpdate({ textShadow: !effectiveTextShadow });
          }}
        >
          <span className={styles.switchThumb} />
        </button>
      </div>

      <div className={styles.footer}>
        <button
          type="button"
          className={styles.resetButton}
          onClick={onResetDefaults}
        >
          Reset to defaults
        </button>
      </div>
    </div>
  );
}
