import { METRICS, type MetricId } from "@sdi/content";
import { type CSSProperties, useId, useRef, useState } from "react";

/** Width of the explanation, in pixels; matches `.explain-pop` in base.css. */
const WIDTH = 260;
const GAP = 6;

/**
 * A small "i" next to a number that explains it: hovering or focusing it shows what the number
 * measures and what it tells you. The text comes from the content package. The explanation is
 * placed relative to the window, so panels that clip their content do not cut it off.
 */
export function Explain({
  metric,
  placement = "above",
  align = "start",
}: {
  metric: MetricId;
  /** Which side of the "i" the explanation opens on. */
  placement?: "above" | "below";
  /** Which edge of the explanation lines up with the "i", so it stays inside its panel. */
  align?: "start" | "end";
}) {
  const [position, setPosition] = useState<CSSProperties>();
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const { term, definition, consequence } = METRICS[metric];

  const open = () => {
    const rect = button.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition({
      left: align === "start" ? rect.left - 8 : rect.right + 8 - WIDTH,
      ...(placement === "above"
        ? { bottom: window.innerHeight - rect.top + GAP }
        : { top: rect.bottom + GAP }),
    });
  };
  const close = () => setPosition(undefined);

  return (
    <span className="explain">
      <button
        ref={button}
        type="button"
        className="explain-button"
        aria-label={`What is ${term.toLowerCase()}?`}
        aria-describedby={position ? id : undefined}
        onMouseEnter={open}
        onMouseLeave={close}
        onFocus={open}
        onBlur={close}
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
        }}
      >
        i
      </button>
      {position && (
        <span role="tooltip" id={id} className="explain-pop" style={position}>
          <b>{term}</b>
          <span>{definition}</span>
          <span className="muted">{consequence}</span>
        </span>
      )}
    </span>
  );
}
