import { useMemo, useState } from "react";
import { playRetries, RETRY_SCENE, type RetryPolicy } from "./retries";

const POLICIES: { id: RetryPolicy; label: string }[] = [
  { id: "fixed", label: "Retry after 100 ms" },
  { id: "backoff", label: "Exponential backoff (100 ms, 200 ms, 400 ms …)" },
  { id: "jitter", label: "Backoff with jitter (a random wait up to that)" },
];
const WIDTH = 280;
const HEIGHT = 100;
const number = (value: number) => value.toLocaleString("en-US");

/**
 * Attempts per 100 ms when 1,000 requests fail together in a 2-second outage and clients retry under
 * the chosen policy: the outage shaded, the service's capacity as a line, and how it ends.
 */
export function RetriesWidget() {
  const [policy, setPolicy] = useState<RetryPolicy>("fixed");
  const [budget, setBudget] = useState(false);
  const outcome = useMemo(() => playRetries({ policy, budget }), [policy, budget]);
  const s = RETRY_SCENE;
  const buckets = outcome.attemptsPerBucket;
  const top = Math.max(s.clients, ...buckets);
  const column = WIDTH / buckets.length;
  const y = (count: number) => HEIGHT - (count / top) * HEIGHT;
  const outageEnd = (s.outageMs / s.durationMs) * WIDTH;
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">When a request fails, the client…</legend>
        {POLICIES.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="retry-policy"
              checked={policy === option.id}
              onChange={() => setPolicy(option.id)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <label className="widget-check">
        <input type="checkbox" checked={budget} onChange={(e) => setBudget(e.target.checked)} />
        <span className="caption">Retry budget: retries at most 20% of requests</span>
      </label>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT + 14}`}
        className="figure-plot"
        role="img"
        aria-label="Attempts per 100 milliseconds over 10 seconds"
      >
        <rect x={0} y={0} width={outageEnd} height={HEIGHT} className="retry-outage" />
        {buckets
          .map((count, i) => ({ count, x: i * column, name: `t${i}` }))
          .filter(({ count }) => count > 0)
          .map(({ count, x, name }) => (
            <rect
              key={name}
              x={x}
              width={Math.max(0.8, column - 0.4)}
              y={y(count)}
              height={HEIGHT - y(count)}
              className="shard-col hot"
            />
          ))}
        <line
          x1={outageEnd}
          x2={WIDTH}
          y1={y(s.capacityPerBucket)}
          y2={y(s.capacityPerBucket)}
          className="shard-fair"
        />
        <text x={2} y={HEIGHT + 11} className="figure-tick">
          0 s
        </text>
        <text x={outageEnd} y={HEIGHT + 11} textAnchor="middle" className="figure-tick">
          back up
        </text>
        <text x={WIDTH - 2} y={HEIGHT + 11} textAnchor="end" className="figure-tick">
          10 s
        </text>
      </svg>
      <p className="hint">
        Shaded: the service is down. Dashed: the most it can take after, 120 attempts per 100 ms.
      </p>
      <p
        className={outcome.succeeded > s.clients * 0.9 ? "widget-verdict ok" : "widget-verdict bad"}
        role="status"
      >
        {number(outcome.succeeded)} of {number(s.clients)} requests got through; {number(outcome.gaveUp)} gave
        up. The service saw {number(outcome.attempts)} attempts, {(outcome.attempts / s.clients).toFixed(1)}×
        the requests.
      </p>
    </div>
  );
}
