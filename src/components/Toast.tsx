import { useEffect } from "react";
import styles from "./Toast.module.css";

const TOAST_DURATION_MS = 8000;

export interface ToastProps {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss: () => void;
  durationMs?: number;
}

export function Toast({
  message,
  actionLabel,
  onAction,
  onDismiss,
  durationMs = TOAST_DURATION_MS,
}: ToastProps) {
  useEffect(() => {
    const timer = setTimeout(() => {
      onDismiss();
    }, durationMs);
    return () => {
      clearTimeout(timer);
    };
  }, [message, durationMs, onDismiss]);

  return (
    <div className={styles.toast} role="status" aria-live="polite">
      <span className={styles.message}>{message}</span>
      {actionLabel && onAction && (
        <>
          <span className={styles.separator} aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            className={styles.actionButton}
            onClick={onAction}
          >
            {actionLabel}
          </button>
        </>
      )}
      <button
        type="button"
        className={styles.dismissButton}
        aria-label="Dismiss notification"
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  );
}
