import { useState } from "react";
import { JOBS, schedule, WINDOW_SECONDS } from "./jitter";

const SPREADS = [0, 10, 30, 60];
const SECONDS = Array.from({ length: WINDOW_SECONDS }, (_, second) => second);

/** Scheduled jobs at the top of the hour, started with a random delay of up to a chosen spread. */
export function JitterWidget() {
  const [spread, setSpread] = useState(0);
  const result = schedule(spread);
  return (
    <div className="widget">
      <div className="geo-places">
        <span className="caption">Random delay of up to</span>
        {SPREADS.map((s) => (
          <button
            key={s}
            type="button"
            className="btn"
            aria-pressed={spread === s}
            onClick={() => setSpread(s)}
          >
            {s} s
          </button>
        ))}
      </div>
      <figure className="jitter-chart" aria-label="Jobs starting in each second of the first minute">
        {SECONDS.map((second) => {
          const count = result.startsPerSecond[second]!;
          return (
            <span
              key={second}
              title={`${second} s: ${count} jobs start`}
              style={{ height: `${(count / result.peakStarts) * 100}%` }}
            />
          );
        })}
      </figure>
      <p className="hint">Each bar is one second of the minute after 2:00, scaled to the busiest second.</p>
      <p className={`widget-verdict ${result.peakRunning > JOBS / 4 ? "bad" : "ok"}`} role="status">
        {result.peakStarts.toLocaleString("en-US")} jobs start in the busiest second, and up to{" "}
        {result.peakRunning.toLocaleString("en-US")} run at once: the workers needed so none waits.
      </p>
    </div>
  );
}
