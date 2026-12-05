import { useEffect, useRef, useState, type DragEvent } from "react";
import styles from "./TabsBar.module.css";

export interface TabDisplayItem {
  id: string;
  title: string;
  pinned: boolean;
}

export interface TabsBarProps {
  tabs: readonly TabDisplayItem[];
  activeTabId: string | null;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onPopOutSticky: (id: string) => void;
  onReorderTabs: (fromIndex: number, toIndex: number) => void;
}

interface TabContextMenuState {
  tabId: string;
  x: number;
  y: number;
}

export function TabsBar({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onPopOutSticky,
  onReorderTabs,
}: TabsBarProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<TabContextMenuState | null>(
    null,
  );
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (contextMenu === null) {
      return;
    }
    const handlePointerDown = (event: globalThis.MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node | null)
      ) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setContextMenu(null);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [contextMenu]);

  if (tabs.length === 0) {
    return null;
  }

  const handleDragStart = (event: DragEvent<HTMLDivElement>, index: number) => {
    setDragIndex(index);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(index));
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>, index: number) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dropIndex !== index) {
      setDropIndex(index);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>, index: number) => {
    event.preventDefault();
    const from =
      dragIndex !== null
        ? dragIndex
        : Number.parseInt(event.dataTransfer.getData("text/plain"), 10);
    if (!Number.isNaN(from) && from !== index) {
      onReorderTabs(from, index);
    }
    setDragIndex(null);
    setDropIndex(null);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDropIndex(null);
  };

  return (
    <div className={styles.tabsBar} role="tablist" aria-label="Open notes">
      {tabs.map((tab, index) => {
        const isActive = tab.id === activeTabId;
        const isDropTarget =
          dropIndex === index && dragIndex !== null && dragIndex !== index;

        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            tabIndex={0}
            draggable
            className={`${styles.tab} ${isActive ? styles.tabActive : ""} ${
              isDropTarget ? styles.tabDropTarget : ""
            }`}
            onClick={() => {
              onSelectTab(tab.id);
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              setContextMenu({
                tabId: tab.id,
                x: event.clientX,
                y: event.clientY,
              });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelectTab(tab.id);
              }
            }}
            onAuxClick={(event) => {
              // Middle-click closes the tab.
              if (event.button === 1) {
                event.preventDefault();
                onCloseTab(tab.id);
              }
            }}
            onDragStart={(event) => {
              handleDragStart(event, index);
            }}
            onDragOver={(event) => {
              handleDragOver(event, index);
            }}
            onDrop={(event) => {
              handleDrop(event, index);
            }}
            onDragEnd={handleDragEnd}
          >
            <span className={styles.tabTitle}>
              {tab.pinned && <span className={styles.pinDot}>★</span>}
              {tab.title || "Untitled"}
            </span>
            <button
              type="button"
              className={styles.closeButton}
              aria-label={`Close ${tab.title || "Untitled"}`}
              onClick={(event) => {
                event.stopPropagation();
                onCloseTab(tab.id);
              }}
            >
              ×
            </button>
          </div>
        );
      })}

      {contextMenu !== null && (
        <div
          ref={menuRef}
          className={styles.tabMenu}
          role="menu"
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
        >
          <button
            type="button"
            role="menuitem"
            className={styles.tabMenuItem}
            onClick={() => {
              const id = contextMenu.tabId;
              setContextMenu(null);
              onPopOutSticky(id);
            }}
          >
            Pop out as sticky
          </button>
          <button
            type="button"
            role="menuitem"
            className={styles.tabMenuItem}
            onClick={() => {
              const id = contextMenu.tabId;
              setContextMenu(null);
              onCloseTab(id);
            }}
          >
            Close tab
          </button>
        </div>
      )}
    </div>
  );
}
