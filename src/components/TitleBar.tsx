import { getCurrentWindow } from "@tauri-apps/api/window";
import type { SaveStatus } from "../state";
import { detectIsMacOS } from "./platform";
import styles from "./TitleBar.module.css";

export interface TitleBarProps {
  saveStatus: SaveStatus;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onBeforeClose?: () => Promise<void>;
}

export function TitleBar({
  saveStatus,
  sidebarCollapsed,
  onToggleSidebar,
  onBeforeClose,
}: TitleBarProps) {
  const isMacOS = detectIsMacOS();
  const sidebarShortcut = isMacOS ? "Cmd+\\" : "Ctrl+\\";

  const handleMinimize = () => {
    void getCurrentWindow().minimize();
  };

  const handleClose = async () => {
    if (onBeforeClose) {
      await onBeforeClose();
    }
    await getCurrentWindow().close();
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
      title={`${sidebarCollapsed ? "Show" : "Hide"} sidebar (${sidebarShortcut})`}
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

  return (
    <header
      className={`${styles.titleBar} ${isMacOS ? styles.macOS : styles.windows}`}
      data-tauri-drag-region
    >
      {isMacOS ? (
        <>
          <div className={styles.leftGroup}>
            <div className={styles.macControls}>
              <button
                type="button"
                className={`${styles.macButton} ${styles.macClose}`}
                aria-label="Close window"
                title="Close"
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
            </div>
            {sidebarToggleButton}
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
          </div>
        </>
      ) : (
        <>
          <div className={styles.leftGroup}>
            {sidebarToggleButton}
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
            <div className={styles.winControls}>
              <button
                type="button"
                className={styles.winButton}
                aria-label="Minimize window"
                title="Minimize"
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
                className={`${styles.winButton} ${styles.winClose}`}
                aria-label="Close window"
                title="Close"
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
