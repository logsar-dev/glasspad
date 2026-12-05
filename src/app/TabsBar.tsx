import { useState, type DragEvent } from "react";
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
  onReorderTabs: (fromIndex: number, toIndex: number) => void;
}

export function TabsBar({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onReorderTabs,
}: TabsBarProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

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
    </div>
  );
}
