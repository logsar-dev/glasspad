export type NoteFilter = "all" | "pinned" | "tasks";

export interface Note {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  has_tasks: boolean;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface NoteEventPayload {
  id: string;
}

export interface WorkspaceEventPayload {
  key: string;
}

export const EVENT_NOTE_CHANGED = "note:changed";
export const EVENT_NOTE_DELETED = "note:deleted";
export const EVENT_WORKSPACE_CHANGED = "workspace:changed";
