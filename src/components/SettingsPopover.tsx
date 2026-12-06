import { useEffect, useRef, useState, type RefObject } from "react";
import {
  MAX_BACKDROP_DIM,
  MIN_BACKDROP_DIM,
  MINIMAL_COLORS,
  STUDIO_BACKDROPS,
  type BackdropFit,
  type BackdropKind,
} from "../backdrops";
import {
  formatHotkeyForDisplay,
  MAX_SURFACE_OPACITY,
  MAX_TEXT_SIZE,
  MIN_SURFACE_OPACITY,
  MIN_TEXT_SIZE,
  resolveTextShadow,
  storeApi,
  type AppSettings,
  type LayoutMode,
  type ThemeMode,
} from "../state";
import { GLASS_STRENGTH_OPTIONS } from "../theme/tokens";
import { detectIsMacOS } from "./platform";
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

const BACKDROP_KIND_OPTIONS: readonly { value: BackdropKind; label: string }[] =
  [
    { value: "none", label: "None" },
    { value: "studio", label: "Studio" },
    { value: "grid", label: "Grid" },
    { value: "minimal", label: "Minimal" },
    { value: "image", label: "Image" },
  ];

const BACKDROP_FIT_OPTIONS: readonly { value: BackdropFit; label: string }[] = [
  { value: "cover", label: "Cover" },
  { value: "contain", label: "Contain" },
];

export interface SettingsPopoverProps {
  settings: AppSettings;
  hasActiveNote: boolean;
  anchorRef: RefObject<HTMLButtonElement | null>;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onChooseBackdropImage: () => void;
  onExportCurrentNote: (format: "md" | "txt") => void;
  onExportAllNotes: () => void;
  onExportWorkspace: () => void;
  onImportFiles: () => void;
  onCheckForUpdates: () => void;
  onOpenAbout: () => void;
  onResetDefaults: () => void;
  onClose: () => void;
}

export function SettingsPopover({
  settings,
  hasActiveNote,
  anchorRef,
  onUpdate,
  onChooseBackdropImage,
  onExportCurrentNote,
  onExportAllNotes,
  onExportWorkspace,
  onImportFiles,
  onCheckForUpdates,
  onOpenAbout,
  onResetDefaults,
  onClose,
}: SettingsPopoverProps) {
  const isMacOS = detectIsMacOS();
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [autostartError, setAutostartError] = useState<string | null>(null);
  const [newQuickNoteDraft, setNewQuickNoteDraft] = useState(() =>
    formatHotkeyForDisplay(settings.hotkeys.newQuickNote, isMacOS),
  );
  const [toggleStickiesDraft, setToggleStickiesDraft] = useState(() =>
    formatHotkeyForDisplay(settings.hotkeys.toggleStickies, isMacOS),
  );
  const [hotkeyErrors, setHotkeyErrors] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    void storeApi
      .getAutostart()
      .then((enabled) => {
        if (!cancelled) {
          setAutostartEnabled(enabled);
        }
      })
      .catch(() => {
        // Ignore outside Tauri runtime.
      });
    return () => {
      cancelled = true;
    };
  }, []);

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

  const handleToggleAutostart = async () => {
    setAutostartError(null);
    try {
      const next = await storeApi.setAutostart(!autostartEnabled);
      setAutostartEnabled(next);
    } catch (err) {
      setAutostartError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleApplyHotkeys = async () => {
    setHotkeyErrors([]);
    try {
      const status = await storeApi.updateGlobalHotkeys({
        newQuickNote: newQuickNoteDraft,
        toggleStickies: toggleStickiesDraft,
      });
      setNewQuickNoteDraft(
        formatHotkeyForDisplay(status.config.newQuickNote, isMacOS),
      );
      setToggleStickiesDraft(
        formatHotkeyForDisplay(status.config.toggleStickies, isMacOS),
      );
      setHotkeyErrors(status.errors);
      onUpdate({ hotkeys: status.config });
    } catch (err) {
      setHotkeyErrors([err instanceof Error ? err.message : String(err)]);
    }
  };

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

      <div className={styles.divider} role="separator" />

      <div className={styles.section}>
        <span className={styles.sectionHeading}>Backdrop (main window)</span>

        <div
          className={styles.segmented}
          role="radiogroup"
          aria-label="Backdrop style"
        >
          {BACKDROP_KIND_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={settings.backdrop.kind === option.value}
              className={`${styles.segmentButton} ${
                settings.backdrop.kind === option.value
                  ? styles.segmentActive
                  : ""
              }`}
              onClick={() => {
                onUpdate({
                  backdrop: { ...settings.backdrop, kind: option.value },
                });
              }}
            >
              {option.label}
            </button>
          ))}
        </div>

        {settings.backdrop.kind === "studio" && (
          <div
            className={styles.segmented}
            role="radiogroup"
            aria-label="Studio preset"
          >
            {STUDIO_BACKDROPS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={settings.backdrop.studioId === preset.id}
                className={`${styles.segmentButton} ${
                  settings.backdrop.studioId === preset.id
                    ? styles.segmentActive
                    : ""
                }`}
                onClick={() => {
                  onUpdate({
                    backdrop: { ...settings.backdrop, studioId: preset.id },
                  });
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
        )}

        {settings.backdrop.kind === "minimal" && (
          <div
            className={styles.swatchRow}
            role="radiogroup"
            aria-label="Minimal backdrop color"
          >
            {MINIMAL_COLORS.map((swatch) => {
              const active = settings.backdrop.minimalColor === swatch.value;
              return (
                <button
                  key={swatch.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={swatch.label}
                  title={swatch.label}
                  className={`${styles.swatchButton} ${
                    active ? styles.swatchButtonActive : ""
                  }`}
                  onClick={() => {
                    onUpdate({
                      backdrop: {
                        ...settings.backdrop,
                        minimalColor: swatch.value,
                      },
                    });
                  }}
                >
                  <span
                    className={styles.swatchCircle}
                    style={{ backgroundColor: swatch.value }}
                  />
                </button>
              );
            })}
          </div>
        )}

        {settings.backdrop.kind === "image" && (
          <>
            <button
              type="button"
              className={styles.fileButton}
              onClick={onChooseBackdropImage}
            >
              {settings.backdrop.imageFilename
                ? "Change reference image..."
                : "Choose PNG / JPG / WebP..."}
            </button>

            <div
              className={styles.segmented}
              role="radiogroup"
              aria-label="Backdrop image fit"
            >
              {BACKDROP_FIT_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={settings.backdrop.fit === option.value}
                  className={`${styles.segmentButton} ${
                    settings.backdrop.fit === option.value
                      ? styles.segmentActive
                      : ""
                  }`}
                  onClick={() => {
                    onUpdate({
                      backdrop: { ...settings.backdrop, fit: option.value },
                    });
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </>
        )}

        {(settings.backdrop.kind === "image" ||
          settings.backdrop.kind === "studio") && (
          <div className={styles.section}>
            <div className={styles.labelRow}>
              <label className={styles.label} htmlFor="backdrop-dim-slider">
                Backdrop Dim
              </label>
              <span className={styles.valueReadout}>
                {settings.backdrop.dim}%
              </span>
            </div>
            <input
              id="backdrop-dim-slider"
              type="range"
              className={styles.slider}
              min={MIN_BACKDROP_DIM}
              max={MAX_BACKDROP_DIM}
              step={1}
              value={settings.backdrop.dim}
              onChange={(event) => {
                onUpdate({
                  backdrop: {
                    ...settings.backdrop,
                    dim: Number(event.target.value),
                  },
                });
              }}
            />
          </div>
        )}
      </div>

      <div className={styles.divider} role="separator" />

      <div className={styles.section}>
        <span className={styles.sectionHeading}>Import &amp; Export</span>
        <div className={styles.fileButtonGrid}>
          <button
            type="button"
            className={styles.fileButton}
            disabled={!hasActiveNote}
            onClick={() => {
              onExportCurrentNote("md");
            }}
          >
            Export note (.md)
          </button>
          <button
            type="button"
            className={styles.fileButton}
            disabled={!hasActiveNote}
            onClick={() => {
              onExportCurrentNote("txt");
            }}
          >
            Export note (.txt)
          </button>
          <button
            type="button"
            className={styles.fileButton}
            onClick={onExportAllNotes}
          >
            All notes (.md)
          </button>
          <button
            type="button"
            className={styles.fileButton}
            onClick={onExportWorkspace}
          >
            Workspace (.json)
          </button>
          <button
            type="button"
            className={`${styles.fileButton} ${styles.fileButtonWide}`}
            onClick={onImportFiles}
          >
            Import .md, .txt, or .json...
          </button>
        </div>
      </div>

      <div className={styles.divider} role="separator" />

      <div className={styles.section}>
        <span className={styles.sectionHeading}>System</span>

        <div className={styles.toggleRow}>
          <div className={styles.toggleInfo}>
            <span className={styles.label}>Hide from screen sharing</span>
            <span className={styles.hint}>
              Exclude Glass Notes from screen capture
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.hideFromScreenSharing}
            aria-label="Hide from screen sharing"
            className={`${styles.switch} ${
              settings.hideFromScreenSharing ? styles.switchOn : ""
            }`}
            onClick={() => {
              onUpdate({
                hideFromScreenSharing: !settings.hideFromScreenSharing,
              });
            }}
          >
            <span className={styles.switchThumb} />
          </button>
        </div>

        <div className={styles.toggleRow}>
          <div className={styles.toggleInfo}>
            <span className={styles.label}>Launch at login</span>
            <span className={styles.hint}>Start automatically on sign-in</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autostartEnabled}
            aria-label="Launch at login"
            className={`${styles.switch} ${
              autostartEnabled ? styles.switchOn : ""
            }`}
            onClick={() => {
              void handleToggleAutostart();
            }}
          >
            <span className={styles.switchThumb} />
          </button>
        </div>

        {autostartError !== null && (
          <p className={styles.inlineError} role="alert">
            {autostartError}
          </p>
        )}

        {isMacOS && (
          <div className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.label}>Hide Dock icon</span>
              <span className={styles.hint}>Keep app in the menu bar only</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.hideDockIcon}
              aria-label="Hide Dock icon"
              className={`${styles.switch} ${
                settings.hideDockIcon ? styles.switchOn : ""
              }`}
              onClick={() => {
                onUpdate({ hideDockIcon: !settings.hideDockIcon });
              }}
            >
              <span className={styles.switchThumb} />
            </button>
          </div>
        )}
      </div>

      <div className={styles.divider} role="separator" />

      <div className={styles.section}>
        <span className={styles.sectionHeading}>Global Hotkeys</span>

        <div className={styles.hotkeyRow}>
          <label className={styles.label} htmlFor="hotkey-new-quick-note">
            New quick note
          </label>
          <input
            id="hotkey-new-quick-note"
            type="text"
            className={styles.hotkeyInput}
            value={newQuickNoteDraft}
            onChange={(event) => {
              setNewQuickNoteDraft(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                void handleApplyHotkeys();
              }
            }}
          />
        </div>

        <div className={styles.hotkeyRow}>
          <label className={styles.label} htmlFor="hotkey-toggle-stickies">
            Show/Hide stickies
          </label>
          <input
            id="hotkey-toggle-stickies"
            type="text"
            className={styles.hotkeyInput}
            value={toggleStickiesDraft}
            onChange={(event) => {
              setToggleStickiesDraft(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                void handleApplyHotkeys();
              }
            }}
          />
        </div>

        <div className={styles.hotkeyActions}>
          <button
            type="button"
            className={styles.applyButton}
            onClick={() => {
              void handleApplyHotkeys();
            }}
          >
            Apply hotkeys
          </button>
        </div>

        {hotkeyErrors.map((err) => (
          <p key={err} className={styles.inlineError} role="alert">
            {err}
          </p>
        ))}
      </div>

      <div className={styles.footer}>
        <div className={styles.footerLinks}>
          <button
            type="button"
            className={styles.resetButton}
            onClick={onOpenAbout}
          >
            About
          </button>
          <button
            type="button"
            className={styles.resetButton}
            onClick={onCheckForUpdates}
          >
            Check updates
          </button>
        </div>
        <button
          type="button"
          className={styles.resetButton}
          onClick={() => {
            setHotkeyErrors([]);
            setNewQuickNoteDraft(
              formatHotkeyForDisplay("Control+Alt+KeyN", isMacOS),
            );
            setToggleStickiesDraft(
              formatHotkeyForDisplay("Control+Alt+KeyS", isMacOS),
            );
            onResetDefaults();
          }}
        >
          Reset
        </button>
      </div>
    </div>
  );
}
