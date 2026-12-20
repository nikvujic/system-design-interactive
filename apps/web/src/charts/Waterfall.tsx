import type { Trace } from "@sdi/engine";
import { useState, useSyncExternalStore } from "react";
import { latencyOf, pickTraces, type RecentTraces, type Segment, waterfall } from "./traces";

const PICKS = [
  { key: "slowest", label: "Slowest" },
  { key: "typical", label: "Typical" },
  { key: "failed", label: "A failed one" },
] as const;
type Pick = (typeof PICKS)[number]["key"];

const SEGMENT_NAME: Record<Segment["kind"], string> = {
  network: "Network and gateway",
  wait: "Waiting for a core",
  work: "Working",
  calls: "Waiting for what it called",
};

/** Microseconds as milliseconds, with a decimal below 10. */
const duration = (micros: number) => {
  const value = micros / 1000;
  return `${value < 10 ? value.toFixed(1) : Math.round(value).toLocaleString("en-US")} ms`;
};

const OUTCOME: Record<Trace["outcome"], string> = {
  ok: "answered",
  failed: "failed",
  timedOut: "the app gave up waiting",
};

/**
 * One sampled request from the last few seconds, as a waterfall: a row per component it visited, split
 * into waiting, working and waiting for the components it called, with the network time at both ends.
 * It answers "where did the time go?" for the slowest request, a typical one or a failed one.
 */
export function RequestWaterfall({ traces }: { traces: RecentTraces }) {
  const recent = useSyncExternalStore(traces.subscribe, () => traces.current);
  const [pick, setPick] = useState<Pick>("slowest");
  const picked = pickTraces(recent);
  const trace = picked[pick];
  return (
    <div className="waterfall">
      <div className="waterfall-head">
        <fieldset aria-label="Request" className="segmented">
          {PICKS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={pick === key}
              disabled={!picked[key]}
              onClick={() => setPick(key)}
            >
              {label}
            </button>
          ))}
        </fieldset>
        <span className="caption">
          {recent.length === 0
            ? "Press play: a few requests a second are followed through the design."
            : "From the last 10 seconds. Pause to keep one on screen."}
        </span>
      </div>
      {trace ? (
        <TraceView trace={trace} />
      ) : (
        recent.length > 0 && <p className="hint">None in the last 10 seconds.</p>
      )}
    </div>
  );
}

function TraceView({ trace }: { trace: Trace }) {
  const { rows, spent } = waterfall(trace);
  const span = Math.max(1, ...rows.map((row) => row.to));
  const parts = [
    ["network", spent.network],
    ["waiting for a core", spent.wait],
    ["working", spent.work],
    [trace.tries > 1 ? "between tries" : "other", spent.other],
  ] as const;
  const breakdown = parts
    .filter(([, value]) => value >= 50)
    .map(([name, value]) => `${name} ${duration(value)}`)
    .join(" · ");
  return (
    <>
      <p className="waterfall-summary">
        <b className="waterfall-total">{duration(latencyOf(trace))}</b>, {OUTCOME[trace.outcome]}
        {trace.tries > 1 && ` after ${trace.tries} tries`}
        {breakdown && `: ${breakdown}`}
      </p>
      <ol className="waterfall-rows">
        {rows.map((row, i) => (
          // Rows follow the request's path and never reorder while shown, so the index is stable.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above.
          <li key={i} className="waterfall-row">
            <span className="waterfall-label" style={{ paddingLeft: row.depth * 12 }}>
              {row.label}
              {row.refused && <span className="waterfall-refused"> refused</span>}
            </span>
            <span className="waterfall-track">
              {row.segments.length === 0 && (
                <span className="waterfall-moment" style={{ left: `${(row.from / span) * 100}%` }} />
              )}
              {row.segments.map((segment) => (
                <span
                  key={segment.kind}
                  className={`waterfall-seg ${segment.kind}`}
                  title={`${SEGMENT_NAME[segment.kind]}: ${duration(segment.to - segment.from)}`}
                  style={{
                    left: `${(segment.from / span) * 100}%`,
                    width: `${((segment.to - segment.from) / span) * 100}%`,
                  }}
                />
              ))}
            </span>
            <span className="waterfall-time">{row.to > row.from ? duration(row.to - row.from) : "–"}</span>
          </li>
        ))}
      </ol>
      <ul className="waterfall-legend" aria-label="Legend">
        {(["network", "wait", "work", "calls"] as const).map((kind) => (
          <li key={kind}>
            <span className={`waterfall-swatch ${kind}`} />
            {SEGMENT_NAME[kind]}
          </li>
        ))}
      </ul>
    </>
  );
}
