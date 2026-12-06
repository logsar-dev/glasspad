import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { useNotesStore } from "./notesStore";
import { useSettingsStore, WORKSPACE_KEY_SETTINGS } from "./settingsStore";
import {
  EVENT_NOTE_CHANGED,
  EVENT_NOTE_DELETED,
  EVENT_NOTES_RELOADED,
  EVENT_WORKSPACE_CHANGED,
  type NoteEventPayload,
  type WorkspaceEventPayload,
} from "./types";
import { useWorkspaceStore } from "./workspaceStore";

/**
 * Subscribes this window's Zustand stores to Rust change events.
 * Returns a synchronous cleanup function suitable for React `useEffect`.
 */
export function subscribeStoreEvents(): () => void {
  let disposed = false;
  const unlisteners: UnlistenFn[] = [];

  const register = async () => {
    const fns = await Promise.all([
      listen<NoteEventPayload>(EVENT_NOTE_CHANGED, (event) => {
        void useNotesStore.getState().handleNoteChanged(event.payload.id);
      }),
      listen<NoteEventPayload>(EVENT_NOTE_DELETED, (event) => {
        useNotesStore.getState().handleNoteDeleted(event.payload.id);
      }),
      listen(EVENT_NOTES_RELOADED, () => {
        void useNotesStore.getState().hydrate();
      }),
      listen<WorkspaceEventPayload>(EVENT_WORKSPACE_CHANGED, (event) => {
        const key = event.payload.key;
        void useWorkspaceStore.getState().handleWorkspaceChanged(key);
        if (key === WORKSPACE_KEY_SETTINGS) {
          void useSettingsStore.getState().handleSettingsChanged();
        }
      }),
    ]);

    if (disposed) {
      for (const unlisten of fns) {
        unlisten();
      }
    } else {
      unlisteners.push(...fns);
    }
  };

  void register();

  return () => {
    disposed = true;
    while (unlisteners.length > 0) {
      const unlisten = unlisteners.pop();
      if (unlisten) {
        unlisten();
      }
    }
  };
}
