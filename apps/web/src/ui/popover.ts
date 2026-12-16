import { type CSSProperties, useRef, useState } from "react";

/** Width of a popover, in pixels; matches `.explain-pop` in base.css. */
export const POPOVER_WIDTH = 260;
const GAP = 6;

/**
 * Where a small popover opens next to the element that shows it, placed relative to the window so
 * panels that clip their content do not cut it off. `open` measures the anchor, `close` hides it.
 */
export function usePopover<T extends HTMLElement>(
  placement: "above" | "below",
  align: "start" | "end",
): { anchor: React.RefObject<T | null>; position: CSSProperties | undefined; open(): void; close(): void } {
  const [position, setPosition] = useState<CSSProperties>();
  const anchor = useRef<T>(null);
  return {
    anchor,
    position,
    open: () => {
      const rect = anchor.current?.getBoundingClientRect();
      if (!rect) return;
      // Keep the popover inside the window horizontally.
      const preferred = align === "start" ? rect.left - 8 : rect.right + 8 - POPOVER_WIDTH;
      const left = Math.max(8, Math.min(preferred, window.innerWidth - POPOVER_WIDTH - 8));
      setPosition({
        left,
        ...(placement === "above"
          ? { bottom: window.innerHeight - rect.top + GAP }
          : { top: rect.bottom + GAP }),
      });
    },
    close: () => setPosition(undefined),
  };
}
