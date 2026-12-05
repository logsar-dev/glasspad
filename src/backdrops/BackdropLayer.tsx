import { studioBackdropUrl, type BackdropSettings } from "./index";
import styles from "./BackdropLayer.module.css";

export interface BackdropLayerProps {
  backdrop: BackdropSettings;
  imageDataUrl: string | null;
}

export function BackdropLayer({ backdrop, imageDataUrl }: BackdropLayerProps) {
  if (backdrop.kind === "none") {
    return null;
  }

  const dimAlpha = Math.max(0, Math.min(80, backdrop.dim)) / 100;

  return (
    <div className={styles.backdrop} aria-hidden="true">
      {backdrop.kind === "studio" && (
        <img
          src={studioBackdropUrl(backdrop.studioId)}
          alt=""
          className={`${styles.image} ${styles.fitCover}`}
        />
      )}

      {backdrop.kind === "grid" && <div className={styles.grid} />}

      {backdrop.kind === "minimal" && (
        <div
          className={styles.minimal}
          style={{ backgroundColor: backdrop.minimalColor }}
        />
      )}

      {backdrop.kind === "image" && imageDataUrl !== null && (
        <img
          src={imageDataUrl}
          alt=""
          className={`${styles.image} ${
            backdrop.fit === "contain" ? styles.fitContain : styles.fitCover
          }`}
        />
      )}

      {(backdrop.kind === "image" || backdrop.kind === "studio") &&
        dimAlpha > 0 && (
          <div className={styles.dimScrim} style={{ opacity: dimAlpha }} />
        )}
    </div>
  );
}
