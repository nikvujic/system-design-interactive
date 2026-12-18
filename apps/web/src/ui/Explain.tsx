import { METRICS, type MetricId } from "@sdi/content";
import { useId } from "react";
import { usePopover } from "./popover";

/**
 * A small "i" next to a number that explains it: hovering or focusing it shows what the number
 * measures and what it tells you. The text comes from the content package.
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
  const { anchor, position, open, close } = usePopover<HTMLButtonElement>(placement, align);
  const id = useId();
  const { term, definition, consequence } = METRICS[metric];

  return (
    <span className="explain">
      <button
        ref={anchor}
        type="button"
        className="explain-button"
        aria-label={`What is ${term.toLowerCase()}?`}
        aria-describedby={position ? id : undefined}
        onMouseEnter={open}
        onMouseLeave={close}
        onFocus={open}
        onBlur={close}
        onKeyDown={(event) => {
          // Escape closes the popover and goes no further, so the canvas keeps its selection.
          if (event.key === "Escape" && position) {
            event.stopPropagation();
            close();
          }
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
