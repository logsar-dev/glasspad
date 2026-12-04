import { getCurrentWindow } from "@tauri-apps/api/window";
import { platform } from "@tauri-apps/plugin-os";
import styles from "./TitleBar.module.css";

function detectIsMacOS(): boolean {
  try {
    return platform() === "macos";
  } catch {
    return navigator.userAgent.toLowerCase().includes("mac");
  }
}

export function TitleBar() {
  const isMacOS = detectIsMacOS();

  const handleMinimize = () => {
    void getCurrentWindow().minimize();
  };

  const handleClose = () => {
    void getCurrentWindow().close();
  };

  return (
    <header
      className={`${styles.titleBar} ${isMacOS ? styles.macOS : styles.windows}`}
      data-tauri-drag-region
    >
      {isMacOS ? (
        <>
          <div className={styles.macControls}>
            <button
              type="button"
              className={`${styles.macButton} ${styles.macClose}`}
              aria-label="Close window"
              title="Close"
              onClick={handleClose}
            />
            <button
              type="button"
              className={`${styles.macButton} ${styles.macMinimize}`}
              aria-label="Minimize window"
              title="Minimize"
              onClick={handleMinimize}
            />
          </div>
          <span className={styles.title} data-tauri-drag-region>
            Glass Notes
          </span>
          <div className={styles.macSpacer} data-tauri-drag-region />
        </>
      ) : (
        <>
          <span className={styles.title} data-tauri-drag-region>
            Glass Notes
          </span>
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
              onClick={handleClose}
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
        </>
      )}
    </header>
  );
}
