import { invoke } from "@tauri-apps/api/core";
import type { GlassStrength } from "../theme/tokens";
import type { Note, NoteFilter } from "./types";

export async function listNotes(filter: NoteFilter = "all"): Promise<Note[]> {
  return invoke<Note[]>("list_notes", { filter });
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

export async function searchNotes(query: string): Promise<Note[]> {
  return invoke<Note[]>("search_notes", { query });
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

// TEMP: Phase 1 multi-window sync test command
export async function openSecondWindow(): Promise<string> {
  return invoke<string>("open_second_window");
}
