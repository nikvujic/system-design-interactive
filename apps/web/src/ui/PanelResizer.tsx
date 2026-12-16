import { type PanelSide, useLayoutStore } from "./layout-store";

/** How far one arrow-key press moves a panel border, in pixels. */
const KEY_STEP = 16;

/**
 * The draggable border of a side panel. Dragging sets the panel's width; the arrow keys move it in
 * steps for keyboard users, and double-clicking goes back to the default width. It sits over the
 * panel's edge inside `.app-body`, which it measures to turn the pointer position into a width.
 */
export function PanelResizer({ side }: { side: PanelSide }) {
  const width = useLayoutStore((state) => (side === "left" ? state.leftWidth : state.rightWidth));
  const { setWidth, resetWidth } = useLayoutStore.getState();
  const widthAt = (element: HTMLElement, clientX: number) => {
    const body = element.parentElement!.getBoundingClientRect();
    return side === "left" ? clientX - body.left : body.right - clientX;
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a draggable panel border is a focusable separator; no HTML element has this role.
    <div
      className={`panel-resizer ${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={side === "left" ? "Resize the left panel" : "Resize the right panel"}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        event.preventDefault();
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          setWidth(side, widthAt(event.currentTarget, event.clientX));
        }
      }}
      onDoubleClick={() => resetWidth(side)}
      onKeyDown={(event) => {
        const grow = side === "left" ? "ArrowRight" : "ArrowLeft";
        const shrink = side === "left" ? "ArrowLeft" : "ArrowRight";
        if (event.key === grow) setWidth(side, width + KEY_STEP);
        else if (event.key === shrink) setWidth(side, width - KEY_STEP);
        else return;
        event.preventDefault();
      }}
    />
  );
}
