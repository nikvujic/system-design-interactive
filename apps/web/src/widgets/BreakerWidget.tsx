import { useState } from "react";
import { type CallOutcome, callThroughOutage } from "./breaker";
import { Stepper } from "./Stepper";

const SETUP = { callsPerSecond: 10, seconds: 20, outage: { fromMs: 2000, toMs: 12000 }, timeoutMs: 1000 };
const WIDTH = 300;
const HEIGHT = 70;
const x = (ms: number) => (ms / (SETUP.seconds * 1000)) * WIDTH;
const CLASS: Record<CallOutcome, string> = {
  ok: "breaker-ok",
  trialOk: "breaker-trial",
  timedOut: "breaker-timeout",
  trialFailed: "breaker-trial",
  failedFast: "breaker-fast",
};

/**
 * Calls to a dependency that hangs for 10 seconds, with or without a circuit breaker: each call as a
 * mark coloured by what happened to it, when the breaker was open, and how long callers waited.
 */
export function BreakerWidget() {
  const [enabled, setEnabled] = useState(false);
  const [openSeconds, setOpenSeconds] = useState(3);
  const run = callThroughOutage({
    ...SETUP,
    breaker: enabled ? { failuresToOpen: 5, openMs: openSeconds * 1000 } : undefined,
  });
  const fastAfterRecovery = run.calls.filter(
    (c) => c.outcome === "failedFast" && c.atMs >= SETUP.outage.toMs,
  ).length;
  return (
    <div className="widget">
      <label className="widget-check">
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        <span>Circuit breaker: open after 5 failures in a row</span>
      </label>
      {enabled && (
        <Stepper label="Stay open for (s)" value={openSeconds} min={1} max={6} onChange={setOpenSeconds} />
      )}
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="breaker-timeline"
        role="img"
        aria-label="Each call over 20 seconds"
      >
        <rect
          x={x(SETUP.outage.fromMs)}
          y={0}
          width={x(SETUP.outage.toMs) - x(SETUP.outage.fromMs)}
          height={36}
          className="retry-outage"
        />
        {run.calls.map((call) => (
          <line
            key={call.atMs}
            x1={x(call.atMs) + 0.7}
            x2={x(call.atMs) + 0.7}
            y1={6}
            y2={30}
            className={CLASS[call.outcome]}
          />
        ))}
        {run.openSpans.map((span) => (
          <rect
            key={span.fromMs}
            x={x(span.fromMs)}
            y={40}
            width={Math.max(1, x(span.toMs) - x(span.fromMs))}
            height={6}
            className="breaker-open"
          />
        ))}
        <text x={0} y={62} className="figure-tick">
          0 s
        </text>
        <text x={x(SETUP.outage.fromMs)} y={62} className="figure-tick">
          hangs
        </text>
        <text x={x(SETUP.outage.toMs)} y={62} className="figure-tick">
          back
        </text>
        <text x={WIDTH} y={62} textAnchor="end" className="figure-tick">
          20 s
        </text>
      </svg>
      <p className="hint">
        Shaded: the service hangs. Marks: light answered, red timed out after 1 s, amber failed at once,
        violet a trial call. The bar below: the breaker is open.
      </p>
      <p className={`widget-verdict ${run.waitedSeconds > 30 ? "bad" : "ok"}`} role="status">
        {run.sentDuringOutage} calls reached the hanging service, and callers spent {run.waitedSeconds} s
        waiting for timeouts.
        {enabled &&
          (fastAfterRecovery > 0
            ? ` The price: ${fastAfterRecovery} calls failed at once after the service had recovered, until a trial call got through.`
            : "")}
      </p>
    </div>
  );
}
