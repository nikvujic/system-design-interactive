import { useMemo, useState } from "react";
import { Stepper } from "./Stepper";
import { BUCKET_MS, RATE_LIMIT_TRAFFIC, tokenBucket } from "./token-bucket";

const WIDTH = 280;
const HEIGHT = 90;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/**
 * A token bucket limiting a client's traffic over 10 seconds: steady requests, a burst at 3 s and a
 * busy spell from 6 s, as stacked columns of allowed and rejected requests per 200 ms.
 */
export function RateLimitWidget() {
  const [capacity, setCapacity] = useState(10);
  const [refill, setRefill] = useState(10);
  const outcome = useMemo(() => tokenBucket(RATE_LIMIT_TRAFFIC, capacity, refill), [capacity, refill]);
  const top = Math.max(...RATE_LIMIT_TRAFFIC);
  const column = WIDTH / RATE_LIMIT_TRAFFIC.length;
  const height = (count: number) => (count / top) * HEIGHT;
  const columns = RATE_LIMIT_TRAFFIC.map((_, i) => ({
    name: `t${i}`,
    x: i * column,
    allowed: outcome.allowed[i]!,
    rejected: outcome.rejected[i]!,
  }));
  return (
    <div className="widget">
      <div className="widget-controls">
        <Stepper label="Bucket size (burst)" value={capacity} min={1} max={50} onChange={setCapacity} />
        <Stepper label="Refill per second" value={refill} min={1} max={40} onChange={setRefill} />
      </div>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT + 14}`}
        className="figure-plot"
        role="img"
        aria-label="Allowed and rejected requests per 200 milliseconds"
      >
        {columns.map(({ name, x, allowed, rejected }) => (
          <g key={name}>
            <rect
              x={x}
              width={column - 0.6}
              y={HEIGHT - height(allowed)}
              height={height(allowed)}
              className="shard-col hot"
            />
            <rect
              x={x}
              width={column - 0.6}
              y={HEIGHT - height(allowed + rejected)}
              height={height(rejected)}
              className="limit-rejected"
            />
          </g>
        ))}
        <text x={2} y={HEIGHT + 11} className="figure-tick">
          0 s
        </text>
        <text
          x={(3000 / (BUCKET_MS * RATE_LIMIT_TRAFFIC.length)) * WIDTH}
          y={HEIGHT + 11}
          textAnchor="middle"
          className="figure-tick"
        >
          burst
        </text>
        <text
          x={(7000 / (BUCKET_MS * RATE_LIMIT_TRAFFIC.length)) * WIDTH}
          y={HEIGHT + 11}
          textAnchor="middle"
          className="figure-tick"
        >
          busy spell
        </text>
        <text x={WIDTH - 2} y={HEIGHT + 11} textAnchor="end" className="figure-tick">
          10 s
        </text>
      </svg>
      <p className="hint">Light: allowed. Red: rejected. The client normally sends 10 requests a second.</p>
      <p className="widget-verdict ok" role="status">
        {sum(outcome.allowed)} allowed, {sum(outcome.rejected)} rejected. Bursts of up to {capacity} pass at
        once; over time, at most {refill} a second get through.
      </p>
    </div>
  );
}
