import {
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import {
  dragPaneRect,
  resizePaneRect,
  type PaneRect,
  type ResizeHandle,
} from "../state";
import styles from "./FloatingPane.module.css";

const RESIZE_HANDLES: readonly ResizeHandle[] = [
  "n",
  "s",
  "e",
  "w",
  "ne",
  "nw",
  "se",
  "sw",
];

export interface FloatingPaneProps {
  paneRect: PaneRect;
  onPaneRectChange: (nextRect: PaneRect) => void;
  children: ReactNode;
}

export function FloatingPane({
  paneRect,
  onPaneRectChange,
  children,
}: FloatingPaneProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [liveRect, setLiveRect] = useState<PaneRect | null>(null);
  const rect = liveRect ?? paneRect;

  const startInteraction = (
    event: ReactMouseEvent<HTMLDivElement>,
    mode: "drag" | ResizeHandle,
  ) => {
    event.preventDefault();
    event.stopPropagation();

    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const bounds = canvas.getBoundingClientRect();
    const containerW = Math.max(1, bounds.width);
    const containerH = Math.max(1, bounds.height);
    const startX = event.clientX;
    const startY = event.clientY;
    const startRect = liveRect ?? paneRect;

    const computeNext = (clientX: number, clientY: number): PaneRect => {
      const dx = (clientX - startX) / containerW;
      const dy = (clientY - startY) / containerH;
      return mode === "drag"
        ? dragPaneRect(startRect, dx, dy)
        : resizePaneRect(startRect, mode, dx, dy);
    };

    const handleMove = (moveEvent: MouseEvent) => {
      setLiveRect(computeNext(moveEvent.clientX, moveEvent.clientY));
    };

    const handleUp = (upEvent: MouseEvent) => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
      const finalRect = computeNext(upEvent.clientX, upEvent.clientY);
      setLiveRect(null);
      onPaneRectChange(finalRect);
    };

    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
  };

  return (
    <div ref={canvasRef} className={styles.canvas}>
      <div
        className={styles.pane}
        style={{
          left: `${rect.x * 100}%`,
          top: `${rect.y * 100}%`,
          width: `${rect.w * 100}%`,
          height: `${rect.h * 100}%`,
        }}
      >
        <div
          className={styles.dragHeader}
          title="Drag to move floating pane"
          onMouseDown={(event) => {
            startInteraction(event, "drag");
          }}
        >
          <span className={styles.grip} aria-hidden="true" />
        </div>

        <div className={styles.body}>{children}</div>

        {RESIZE_HANDLES.map((handle) => (
          <div
            key={handle}
            className={`${styles.handle} ${styles[`handle_${handle}`]}`}
            aria-hidden="true"
            onMouseDown={(event) => {
              startInteraction(event, handle);
            }}
          />
        ))}
      </div>
    </div>
  );
}
