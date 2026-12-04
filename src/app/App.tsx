import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { TitleBar } from "../components/TitleBar";
import {
  GLASS_STRENGTH_OPTIONS,
  isGlassStrength,
  type GlassStrength,
} from "../theme/tokens";
import styles from "./App.module.css";

export function App() {
  // TEMP: Phase 0 test control
  const [glassStrength, setGlassStrength] = useState<GlassStrength>("medium");
  const [glassError, setGlassError] = useState<string | null>(null);

  // TEMP: Phase 0 test control
  const handleGlassStrengthChange = async (nextValue: string) => {
    if (!isGlassStrength(nextValue)) {
      return;
    }

    setGlassStrength(nextValue);
    setGlassError(null);

    try {
      await invoke("set_glass_strength", { strength: nextValue });
    } catch (error) {
      setGlassError(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className={styles.shell}>
      <TitleBar />
      <main className={styles.content}>
        <div className={styles.card}>
          <h1 className={styles.heading}>Glass Notes — Phase 0</h1>

          {/* TEMP: Phase 0 test control */}
          <label className={styles.controlRow} htmlFor="glass-strength-select">
            <span className={styles.label}>Glass strength</span>
            <select
              id="glass-strength-select"
              className={styles.select}
              value={glassStrength}
              onChange={(event) => {
                void handleGlassStrengthChange(event.target.value);
              }}
            >
              {GLASS_STRENGTH_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          {glassError !== null && (
            <p className={styles.error} role="alert">
              {glassError}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
