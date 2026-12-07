import { invoke } from "@tauri-apps/api/core";
import type { GlassStrength } from "../theme/tokens";
import type {
  AppInfo,
  BackdropImageInfo,
  HotkeyConfig,
  HotkeyStatus,
  ImportNotesSummary,
  ImportWorkspaceSummary,
  MainWindowState,
  Note,
  NoteFilter,
  NoteListItem,
  StickyPatch,
  StickyRecord,
  UpdateInfo,
  WorkspaceImportMode,
  WorkspaceInspection,
} from "./types";

export async function listNotes(
  filter: NoteFilter = "all",
): Promise<NoteListItem[]> {
  return invoke<NoteListItem[]>("list_notes", { filter });
}

export async function getNote(id: string): Promise<Note | null> {
  return invoke<Note | null>("get_note", { id });
}

export async function createNote(body?: string): Promise<Note> {
  return invoke<Note>("create_note", { body: body ?? null });
}

export async function updateNote(id: string, body: string): Promise<Note> {
  return invoke<Note>("update_note", { id, body });
}

export async function pinNote(id: string, pinned: boolean): Promise<Note> {
  return invoke<Note>("pin_note", { id, pinned });
}

export async function duplicateNote(id: string): Promise<Note> {
  return invoke<Note>("duplicate_note", { id });
}

export async function deleteNote(id: string): Promise<void> {
  await invoke<void>("delete_note", { id });
}

export async function restoreNote(id: string): Promise<Note> {
  return invoke<Note>("restore_note", { id });
}

export async function searchNotes(query: string): Promise<NoteListItem[]> {
  return invoke<NoteListItem[]>("search_notes", { query });
}

export async function getWorkspace<T = unknown>(
  key: string,
): Promise<T | null> {
  return invoke<T | null>("get_workspace", { key });
}

export async function setWorkspace(key: string, value: unknown): Promise<void> {
  await invoke<void>("set_workspace", { key, value });
}

export async function setGlassStrength(strength: GlassStrength): Promise<void> {
  await invoke<void>("set_glass_strength", { strength });
}

export async function readyToQuit(): Promise<void> {
  await invoke<void>("ready_to_quit");
}

export async function getMainWindowState(): Promise<MainWindowState> {
  return invoke<MainWindowState>("get_main_window_state");
}

export async function setFloatMode(
  floating: boolean,
): Promise<MainWindowState> {
  return invoke<MainWindowState>("set_float_mode", { floating });
}

export async function listStickies(): Promise<StickyRecord[]> {
  return invoke<StickyRecord[]>("list_stickies");
}

export async function getSticky(noteId: string): Promise<StickyRecord | null> {
  return invoke<StickyRecord | null>("get_sticky", { noteId });
}

export async function openSticky(noteId: string): Promise<StickyRecord> {
  return invoke<StickyRecord>("open_sticky", { noteId });
}

export async function updateSticky(
  noteId: string,
  patch: StickyPatch,
): Promise<StickyRecord> {
  return invoke<StickyRecord>("update_sticky", { noteId, patch });
}

export async function closeSticky(noteId: string): Promise<void> {
  await invoke<void>("close_sticky", { noteId });
}

export async function getStickiesOnly(): Promise<boolean> {
  return invoke<boolean>("get_stickies_only");
}

export async function setStickiesOnly(enabled: boolean): Promise<boolean> {
  return invoke<boolean>("set_stickies_only", { enabled });
}

export async function showMainWindow(): Promise<void> {
  await invoke<void>("show_main_window");
}

export async function setDockIconHidden(hidden: boolean): Promise<void> {
  await invoke<void>("set_dock_icon_hidden", { hidden });
}

export async function setContentProtection(enabled: boolean): Promise<void> {
  await invoke<void>("set_content_protection", { enabled });
}

export async function updateGlobalHotkeys(
  config: HotkeyConfig,
): Promise<HotkeyStatus> {
  return invoke<HotkeyStatus>("update_global_hotkeys", { config });
}

export async function getAutostart(): Promise<boolean> {
  return invoke<boolean>("get_autostart");
}

export async function setAutostart(enabled: boolean): Promise<boolean> {
  return invoke<boolean>("set_autostart", { enabled });
}

export async function exportNoteDialog(
  noteId: string,
  format: "md" | "txt",
): Promise<string | null> {
  return invoke<string | null>("export_note_dialog", { noteId, format });
}

export async function exportAllNotesDialog(): Promise<number | null> {
  return invoke<number | null>("export_all_notes_dialog");
}

export async function exportWorkspaceDialog(): Promise<string | null> {
  return invoke<string | null>("export_workspace_dialog");
}

export async function pickImportFilesDialog(): Promise<string[]> {
  return invoke<string[]>("pick_import_files_dialog");
}

export async function importNoteFiles(
  paths: string[],
): Promise<ImportNotesSummary> {
  return invoke<ImportNotesSummary>("import_note_files", { paths });
}

export async function inspectWorkspaceImport(
  path: string,
): Promise<WorkspaceInspection> {
  return invoke<WorkspaceInspection>("inspect_workspace_import", { path });
}

export async function importWorkspaceJson(
  path: string,
  mode: WorkspaceImportMode,
): Promise<ImportWorkspaceSummary> {
  return invoke<ImportWorkspaceSummary>("import_workspace_json", {
    path,
    mode,
  });
}

export async function pickBackdropImageDialog(): Promise<BackdropImageInfo | null> {
  return invoke<BackdropImageInfo | null>("pick_backdrop_image_dialog");
}

export async function importBackdropImage(
  path: string,
): Promise<BackdropImageInfo> {
  return invoke<BackdropImageInfo>("import_backdrop_image", { path });
}

export async function readBackdropImage(filename: string): Promise<string> {
  return invoke<string>("read_backdrop_image", { filename });
}

export async function getAppInfo(): Promise<AppInfo> {
  return invoke<AppInfo>("get_app_info");
}

export async function openExternalUrl(url: string): Promise<void> {
  await invoke<void>("open_external_url", { url });
}

export async function checkForUpdates(): Promise<UpdateInfo | null> {
  return invoke<UpdateInfo | null>("check_for_updates");
}

export async function installUpdate(): Promise<void> {
  await invoke<void>("install_update");
}

export async function closeMainWindow(): Promise<void> {
  await invoke<void>("close_main_window");
}

export async function openLogsFolder(): Promise<void> {
  await invoke<void>("open_logs_folder");
}

export async function toggleMenubarPanel(): Promise<boolean> {
  return invoke<boolean>("toggle_menubar_panel");
}

export async function hideMenubarPanel(): Promise<void> {
  await invoke<void>("hide_menubar_panel");
}

export async function openStickyFromMenubar(
  noteId: string,
): Promise<StickyRecord> {
  return invoke<StickyRecord>("open_sticky_from_menubar", { noteId });
}

export async function createNoteFromMenubar(): Promise<StickyRecord> {
  return invoke<StickyRecord>("create_note_from_menubar");
}

export async function openNoteInMainFromMenubar(noteId: string): Promise<void> {
  await invoke<void>("open_note_in_main_from_menubar", { noteId });
}
