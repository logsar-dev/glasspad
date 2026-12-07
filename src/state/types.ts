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

export type StickyTint = "clear" | "amber" | "sage" | "sky" | "rose";

export interface StickyRecord {
  noteId: string;
  monitor: string;
  x: number | null;
  y: number | null;
  w: number | null;
  h: number | null;
  tint: StickyTint;
  opacity: number;
  rolledUp: boolean;
  onTop: boolean;
  clickThrough: boolean;
}

export interface StickyPatch {
  tint?: StickyTint;
  opacity?: number;
  rolledUp?: boolean;
  onTop?: boolean;
  clickThrough?: boolean;
}

export interface HotkeyConfig {
  newQuickNote: string;
  toggleStickies: string;
}

export interface HotkeyStatus {
  config: HotkeyConfig;
  errors: string[];
}

export type WorkspaceImportMode = "merge" | "replace";

export interface WorkspaceInspection {
  path: string;
  noteCount: number;
  stickyCount: number;
  exportedAt: string;
}

export interface ImportNotesSummary {
  importedNotes: number;
  noteIds: string[];
}

export interface ImportWorkspaceSummary {
  mode: WorkspaceImportMode;
  importedNotes: number;
  skippedNotes: number;
  importedStickies: number;
}

export interface BackdropImageInfo {
  filename: string;
  dataUrl: string;
}

export interface AppInfo {
  name: string;
  version: string;
  releasesUrl: string;
}

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  body: string | null;
  date: string | null;
}

export interface StickyEventPayload {
  noteId: string;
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
export const EVENT_NOTES_RELOADED = "notes:reloaded";
export const EVENT_WORKSPACE_CHANGED = "workspace:changed";
export const EVENT_STICKY_CHANGED = "sticky:changed";
export const EVENT_APP_WILL_QUIT = "app:will-quit";
export const EVENT_APP_OPEN_NOTE = "app:open-note";
export const EVENT_APP_OPEN_SETTINGS = "app:open-settings";
export const EVENT_APP_OPEN_ABOUT = "app:open-about";
export const EVENT_APP_UPDATE_AVAILABLE = "app:update-available";
export const EVENT_MENUBAR_PANEL_OPENED = "menubar:opened";

export const WORKSPACE_KEY_TABS = "tabs";
export const WORKSPACE_KEY_SIDEBAR = "sidebar";
export const WORKSPACE_KEY_MAIN_WINDOW = "mainWindow";
export const WORKSPACE_KEY_STICKIES_ONLY = "stickiesOnly";
