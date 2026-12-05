export type NoteFilter = "all" | "pinned" | "tasks";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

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

export interface NoteListItem {
  id: string;
  title: string;
  preview: string;
  pinned: boolean;
  has_tasks: boolean;
  created_at: number;
  updated_at: number;
}

export interface TabsWorkspaceState {
  openTabIds: string[];
  activeTabId: string | null;
}

export interface SidebarWorkspaceState {
  collapsed: boolean;
  width: number;
}

export interface WindowRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MainWindowState {
  floating: boolean;
  normalRect: WindowRect | null;
  floatRect: WindowRect | null;
}

export interface DeletedToastState {
  noteId: string;
  title: string;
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
export const EVENT_APP_WILL_QUIT = "app:will-quit";

export const WORKSPACE_KEY_TABS = "tabs";
export const WORKSPACE_KEY_SIDEBAR = "sidebar";
export const WORKSPACE_KEY_MAIN_WINDOW = "mainWindow";
