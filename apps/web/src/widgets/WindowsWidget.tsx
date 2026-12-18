import { useState } from "react";
import { type Counting, countClicks, WINDOW_SECONDS } from "./windows";

const WAITS = [0, 10, 30, 60];

/** A time as seconds since 12:00, written as a clock time. */
const clock = (seconds: number) =>
  `12:${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * Clicks counted per minute while some arrive late: by the minute they happened, waiting a chosen
 * time for stragglers, or by the minute they arrived.
 */
export function WindowsWidget() {
  const [counting, setCounting] = useState<Counting>("eventTime");
  const [wait, setWait] = useState(0);
  const counts = countClicks(counting, wait);
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">Which minute a click counts in</legend>
        <label className="widget-check">
          <input
            type="radio"
            name="windows-counting"
            checked={counting === "eventTime"}
            onChange={() => setCounting("eventTime")}
          />
          <span>The minute the user clicked (event time)</span>
        </label>
        <label className="widget-check">
          <input
            type="radio"
            name="windows-counting"
            checked={counting === "arrivalTime"}
            onChange={() => setCounting("arrivalTime")}
          />
          <span>The minute the click reached the counter (arrival time)</span>
        </label>
      </fieldset>
      {counting === "eventTime" && (
        <div className="geo-places">
          <span className="caption">Wait for late clicks</span>
          {WAITS.map((seconds) => (
            <button
              key={seconds}
              type="button"
              className="btn"
              aria-pressed={wait === seconds}
              onClick={() => setWait(seconds)}
            >
              {seconds} s
            </button>
          ))}
        </div>
      )}
      <ul className="window-list">
        {counts.windows.map((window) => (
          <li key={window.start}>
            <span className="mono">
              {clock(window.start)}–{clock(window.start + WINDOW_SECONDS)}
            </span>
            <b>
              {window.counted.length} {window.counted.length === 1 ? "click" : "clicks"}
            </b>
            <span className="mono faint">{window.counted.join(" ")}</span>
            <span className="hint">
              {window.publishedAt === undefined ? "still open" : `published at ${clock(window.publishedAt)}`}
            </span>
          </li>
        ))}
      </ul>
      <p
        className={`widget-verdict ${counts.dropped.length + counts.misplaced.length > 0 ? "bad" : "ok"}`}
        role="status"
      >
        {counts.dropped.length > 0
          ? `Dropped as late: ${counts.dropped.join(", ")}.`
          : counts.misplaced.length > 0
            ? `Counted in the wrong minute: ${counts.misplaced.join(", ")}.`
            : "Every click is counted, in the minute it happened."}
      </p>
    </div>
  );
}
