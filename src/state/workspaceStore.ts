import { create } from "zustand";
import * as api from "./api";

export function applyWorkspaceEntry(
  values: Readonly<Record<string, unknown>>,
  key: string,
  value: unknown | null,
): Record<string, unknown> {
  const next = { ...values };
  if (value === null || value === undefined) {
    delete next[key];
  } else {
    next[key] = value;
  }
  return next;
}

export interface WorkspaceState {
  values: Record<string, unknown>;
  error: string | null;

  loadKey: (key: string) => Promise<unknown | null>;
  setKey: (key: string, value: unknown) => Promise<void>;
  handleWorkspaceChanged: (key: string) => Promise<void>;
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  values: {},
  error: null,

  loadKey: async (key) => {
    set({ error: null });
    try {
      const value = await api.getWorkspace(key);
      set((state) => ({
        values: applyWorkspaceEntry(state.values, key, value),
      }));
      return value;
    } catch (error) {
      set({ error: toErrorMessage(error) });
      return null;
    }
  },

  setKey: async (key, value) => {
    set({ error: null });
    try {
      await api.setWorkspace(key, value);
      set((state) => ({
        values: applyWorkspaceEntry(state.values, key, value),
      }));
    } catch (error) {
      set({ error: toErrorMessage(error) });
    }
  },

  handleWorkspaceChanged: async (key) => {
    try {
      const value = await api.getWorkspace(key);
      set((state) => ({
        values: applyWorkspaceEntry(state.values, key, value),
      }));
    } catch (error) {
      set({ error: toErrorMessage(error) });
    }
  },
}));
