export interface Note {
  id: string;
  title: string;
  content: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export type ThemeMode = 'dark' | 'light';
export type BackdropMode = 'studio' | 'grid' | 'solid' | 'custom';
export type NoteFilter = 'all' | 'pinned' | 'checklists';
export type ViewMode = 'write' | 'split' | 'preview';
export type LayoutMode = 'docked' | 'overlay';

export interface OverlayBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type StickyTint = 'glass' | 'amber' | 'sage' | 'sky' | 'rose';

export interface StickyWindowState {
  id: string;
  noteId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  tint: StickyTint;
  collapsed: boolean;
  zIndex: number;
  viewMode: 'write' | 'preview';
  opacity?: number; // optional per-sticky override (0.30 - 0.98)
}

export interface GlassSettings {
  theme: ThemeMode;
  opacity: number; // 0.30 - 0.98
  blur: number; // 0 - 24 px
  backdropMode: BackdropMode;
  customBackdropDataUrl: string | null;
  layoutMode: LayoutMode;
  overlayBounds: OverlayBounds;
  fontSize: number; // 14 - 18 px
}

export interface ToastMessage {
  id: string;
  text: string;
  tone?: 'neutral' | 'success' | 'error';
  undoLabel?: string;
  onUndo?: () => void;
}

// Document Picture-in-Picture API type declarations
export interface DocumentPictureInPictureOptions {
  width?: number;
  height?: number;
  disallowReturnToOpener?: boolean;
}

export interface DocumentPictureInPicture extends EventTarget {
  requestWindow(options?: DocumentPictureInPictureOptions): Promise<Window>;
  readonly window: Window | null;
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPicture;
  }
}
