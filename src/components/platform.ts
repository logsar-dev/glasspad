import { platform } from "@tauri-apps/plugin-os";

export function detectIsMacOS(): boolean {
  try {
    return platform() === "macos";
  } catch {
    return navigator.userAgent.toLowerCase().includes("mac");
  }
}
