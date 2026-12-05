import type { TabsWorkspaceState } from "./types";

export function openTab(
  openTabIds: readonly string[],
  noteId: string,
): TabsWorkspaceState {
  if (openTabIds.includes(noteId)) {
    return {
      openTabIds: [...openTabIds],
      activeTabId: noteId,
    };
  }
  return {
    openTabIds: [...openTabIds, noteId],
    activeTabId: noteId,
  };
}

export function closeTab(
  openTabIds: readonly string[],
  activeTabId: string | null,
  noteId: string,
): TabsWorkspaceState {
  const index = openTabIds.indexOf(noteId);
  if (index === -1) {
    return {
      openTabIds: [...openTabIds],
      activeTabId,
    };
  }

  const nextTabs = openTabIds.filter((id) => id !== noteId);
  if (activeTabId !== noteId) {
    return {
      openTabIds: nextTabs,
      activeTabId,
    };
  }

  // Prefer the tab now occupying the closed slot, otherwise the previous tab.
  const nextActive = nextTabs[index] ?? nextTabs[index - 1] ?? null;
  return {
    openTabIds: nextTabs,
    activeTabId: nextActive,
  };
}

export function reorderTabs(
  openTabIds: readonly string[],
  fromIndex: number,
  toIndex: number,
): string[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= openTabIds.length ||
    toIndex >= openTabIds.length ||
    fromIndex === toIndex
  ) {
    return [...openTabIds];
  }

  const next = [...openTabIds];
  const [moved] = next.splice(fromIndex, 1);
  if (moved === undefined) {
    return [...openTabIds];
  }
  next.splice(toIndex, 0, moved);
  return next;
}

export function cycleTab(
  openTabIds: readonly string[],
  activeTabId: string | null,
  direction: 1 | -1,
): string | null {
  if (openTabIds.length === 0) {
    return null;
  }
  if (activeTabId === null) {
    return openTabIds[0] ?? null;
  }
  const currentIndex = openTabIds.indexOf(activeTabId);
  if (currentIndex === -1) {
    return openTabIds[0] ?? null;
  }
  const nextIndex =
    (currentIndex + direction + openTabIds.length) % openTabIds.length;
  return openTabIds[nextIndex] ?? null;
}

export function reconcileTabs(
  saved: TabsWorkspaceState | null,
  validIds: ReadonlySet<string>,
): TabsWorkspaceState {
  if (!saved || !Array.isArray(saved.openTabIds)) {
    return { openTabIds: [], activeTabId: null };
  }

  const seen = new Set<string>();
  const openTabIds: string[] = [];
  for (const id of saved.openTabIds) {
    if (typeof id === "string" && validIds.has(id) && !seen.has(id)) {
      seen.add(id);
      openTabIds.push(id);
    }
  }

  const activeTabId =
    saved.activeTabId !== null && seen.has(saved.activeTabId)
      ? saved.activeTabId
      : (openTabIds[0] ?? null);

  return { openTabIds, activeTabId };
}
