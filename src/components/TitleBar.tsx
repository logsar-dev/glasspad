import { type MouseEvent, type RefObject } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { SaveStatus } from "../state";
import { detectIsMacOS } from "./platform";
import styles from "./TitleBar.module.css";

export interface TitleBarProps {
  saveStatus: SaveStatus;
  sidebarCollapsed: boolean;
  isMaximized: boolean;
  isFloating: boolean;
  settingsOpen: boolean;
  settingsButtonRef: RefObject<HTMLButtonElement | null>;
  onToggleSidebar: () => void;
  onToggleFloat: () => void;
  onStickiesOnly: () => void;
  onToggleSettings: () => void;
  onMaximizeChange: (maximized: boolean) => void;
  onBeforeClose?: () => Promise<void>;
  onClose?: () => Promise<void> | void;
}

export function TitleBar({
  saveStatus,
  sidebarCollapsed,
  isMaximized,
  isFloating,
  settingsOpen,
  settingsButtonRef,
  onToggleSidebar,
  onToggleFloat,
  onStickiesOnly,
  onToggleSettings,
  onMaximizeChange,
  onBeforeClose,
  onClose,
}: TitleBarProps) {
  const isMacOS = detectIsMacOS();
  const mod = isMacOS ? "Cmd" : "Ctrl";

  const handleMinimize = () => {
    void getCurrentWindow().minimize();
  };

  const handleToggleMaximize = async () => {
    try {
      const win = getCurrentWindow();
      await win.toggleMaximize();
      const nextMaximized = await win.isMaximized();
      onMaximizeChange(nextMaximized);
    } catch {
      // Ignore outside Tauri runtime.
    }
  };

  const handleClose = async () => {
    if (onClose) {
      await onClose();
      return;
    }
    if (onBeforeClose) {
      await onBeforeClose();
    }
    await getCurrentWindow().close();
  };

  const handleDoubleClick = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button")) {
      return;
    }
    void handleToggleMaximize();
  };

  const statusText =
    saveStatus === "saving"
      ? "Saving..."
      : saveStatus === "saved"
        ? "Saved"
        : saveStatus === "error"
          ? "Not saved"
          : "";
  const statusClassName =
    saveStatus === "error"
      ? `${styles.saveStatus} ${styles.saveStatusError}`
      : styles.saveStatus;

  const sidebarToggleButton = (
    <button
      type="button"
      className={styles.iconButton}
      aria-label={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
      title={`${sidebarCollapsed ? "Show" : "Hide"} sidebar (${mod}+\\)`}
      onClick={onToggleSidebar}
    >
      <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
        <rect
          x="1.5"
          y="2.5"
          width="13"
          height="11"
          rx="2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        />
        <line
          x1="5.5"
          y1="2.5"
          x2="5.5"
          y2="13.5"
          stroke="currentColor"
          strokeWidth="1.2"
        />
      </svg>
    </button>
  );

  const floatButton = (
    <button
      type="button"
      className={`${styles.iconButton} ${
        isFloating ? styles.iconButtonActive : ""
      }`}
      aria-label={isFloating ? "Exit Float on Top" : "Float on Top"}
      aria-pressed={isFloating}
      title={`${isFloating ? "Exit Float on Top" : "Float on Top"} (${mod}+Shift+F)`}
      onClick={onToggleFloat}
    >
      <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
        <rect
          x="2"
          y="5.5"
          width="8.5"
          height="8.5"
          rx="1.6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          opacity="0.55"
        />
        <rect
          x="5.5"
          y="2"
          width="8.5"
          height="8.5"
          rx="1.6"
          fill={isFloating ? "currentColor" : "none"}
          fillOpacity={isFloating ? "0.22" : undefined}
          stroke="currentColor"
          strokeWidth="1.3"
        />
      </svg>
    </button>
  );

  const stickiesOnlyButton = (
    <button
      type="button"
      className={styles.iconButton}
      aria-label="Stickies Only mode"
      title="Stickies Only (hide main window)"
      onClick={onStickiesOnly}
    >
      <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
        <rect
          x="2.2"
          y="2.2"
          width="11.6"
          height="11.6"
          rx="2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        />
        <path
          d="M9.8 13.8V10.5a.7.7 0 0 1 .7-.7h3.3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        />
      </svg>
    </button>
  );

  const settingsButton = (
    <button
      ref={settingsButtonRef}
      type="button"
      className={`${styles.iconButton} ${
        settingsOpen ? styles.iconButtonActive : ""
      }`}
      aria-label="Settings"
      aria-haspopup="dialog"
      aria-expanded={settingsOpen}
      title={`Settings (${mod}+,)`}
      onClick={onToggleSettings}
    >
      <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
        <circle
          cx="8"
          cy="8"
          r="2.3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
        />
        <path
          d="M8 1.8v1.5M8 12.7v1.5M1.8 8h1.5M12.7 8h1.5M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );

  return (
    <header
      className={`${styles.titleBar} ${isMacOS ? styles.macOS : styles.windows}`}
      data-tauri-drag-region
      onDoubleClick={handleDoubleClick}
    >
      {isMacOS ? (
        <>
          <div className={styles.leftGroup}>
            <div className={styles.macControls} data-tauri-drag-region="false">
              <button
                type="button"
                className={`${styles.macButton} ${styles.macClose}`}
                aria-label="Close window"
                title="Close"
                data-tauri-drag-region="false"
                onClick={() => {
                  void handleClose();
                }}
              />
              <button
                type="button"
                className={`${styles.macButton} ${styles.macMinimize}`}
                aria-label="Minimize window"
                title="Minimize"
                onClick={handleMinimize}
              />
              <button
                type="button"
                className={`${styles.macButton} ${styles.macZoom}`}
                aria-label={isMaximized ? "Restore window" : "Zoom window"}
                title={isMaximized ? "Restore" : "Zoom"}
                onClick={() => {
                  void handleToggleMaximize();
                }}
              />
            </div>
            {!isFloating && sidebarToggleButton}
          </div>

          <span className={styles.title} data-tauri-drag-region>
            Glass Notes
          </span>

          <div className={styles.rightGroup} data-tauri-drag-region>
            {statusText !== "" && (
              <span className={statusClassName} aria-live="polite">
                {statusText}
              </span>
            )}
            {stickiesOnlyButton}
            {floatButton}
            {settingsButton}
          </div>
        </>
      ) : (
        <>
          <div className={styles.leftGroup} data-tauri-drag-region>
            {!isFloating && sidebarToggleButton}
            <span className={styles.title} data-tauri-drag-region>
              Glass Notes
            </span>
          </div>

          <div className={styles.rightGroup} data-tauri-drag-region>
            {statusText !== "" && (
              <span className={statusClassName} aria-live="polite">
                {statusText}
              </span>
            )}
            {stickiesOnlyButton}
            {floatButton}
            {settingsButton}
            <div className={styles.winControls} data-tauri-drag-region="false">
              <button
                type="button"
                className={styles.winButton}
                aria-label="Minimize window"
                title="Minimize"
                data-tauri-drag-region="false"
                onClick={handleMinimize}
              >
                <svg
                  width="10"
                  height="10"
                  viewBox="0 0 10 10"
                  aria-hidden="true"
                >
                  <line
                    x1="1"
                    y1="5"
                    x2="9"
                    y2="5"
                    stroke="currentColor"
                    strokeWidth="1.2"
                  />
                </svg>
              </button>
              <button
                type="button"
                className={styles.winButton}
                aria-label={isMaximized ? "Restore window" : "Maximize window"}
                title={isMaximized ? "Restore" : "Maximize"}
                onClick={() => {
                  void handleToggleMaximize();
                }}
              >
                {isMaximized ? (
                  <svg
                    width="10"
                    height="10"
                    viewBox="0 0 10 10"
                    aria-hidden="true"
                  >
                    <rect
                      x="1.5"
                      y="3"
                      width="5.5"
                      height="5.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.1"
                    />
                    <path
                      d="M3 3V1.5h5.5V7H7"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.1"
                    />
                  </svg>
                ) : (
                  <svg
                    width="10"
                    height="10"
                    viewBox="0 0 10 10"
                    aria-hidden="true"
                  >
                    <rect
                      x="1.5"
                      y="1.5"
                      width="7"
                      height="7"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.1"
                    />
                  </svg>
                )}
              </button>
              <button
                type="button"
                className={`${styles.winButton} ${styles.winClose}`}
                aria-label="Close window"
                title="Close"
                data-tauri-drag-region="false"
                onClick={() => {
                  void handleClose();
                }}
              >
                <svg
                  width="10"
                  height="10"
                  viewBox="0 0 10 10"
                  aria-hidden="true"
                >
                  <line
                    x1="1.5"
                    y1="1.5"
                    x2="8.5"
                    y2="8.5"
                    stroke="currentColor"
                    strokeWidth="1.2"
                  />
                  <line
                    x1="8.5"
                    y1="1.5"
                    x2="1.5"
                    y2="8.5"
                    stroke="currentColor"
                    strokeWidth="1.2"
                  />
                </svg>
              </button>
            </div>
          </div>
        </>
      )}
    </header>
  );
}
