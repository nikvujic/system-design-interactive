import { useState } from "react";
import {
  BULKHEAD_SLOTS,
  HANG,
  PER_SECOND,
  type Protections,
  runShop,
  THREADS,
  TIMEOUT_MS,
  type Totals,
} from "./bulkhead";

const OPTIONS: { id: keyof Protections; label: string }[] = [
  { id: "bulkhead", label: `Bulkhead: at most ${BULKHEAD_SLOTS} threads may wait on recommendations` },
  { id: "timeout", label: `Timeout: give up on recommendations after ${TIMEOUT_MS} ms` },
  { id: "fallback", label: "Fallback: show the product page without recommendations" },
];
const WIDTH = 300;
const HEIGHT = 70;
/** Room at each side for the first and last axis labels. */
const PAD = 12;

/**
 * Ten seconds of a shop whose recommendations service hangs from second 2 to 8, with chosen
 * protections: checkouts that succeed in each second, and what happened to every request.
 */
export function BulkheadWidget() {
  const [protections, setProtections] = useState<Protections>({
    bulkhead: false,
    timeout: false,
    fallback: false,
  });
  const run = runShop(protections);
  const bar = (WIDTH - 2 * PAD) / run.checkoutsPerSecond.length;
  const row = (name: string, totals: Totals) => (
    <tr>
      <th scope="row">{name}</th>
      <td>{totals.ok}</td>
      <td>{totals.degraded}</td>
      <td className={totals.failed > 0 ? "bad" : undefined}>{totals.failed}</td>
    </tr>
  );
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">
          {THREADS} threads · {PER_SECOND} product pages and {PER_SECOND} checkouts a second
        </legend>
        {OPTIONS.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="checkbox"
              checked={protections[option.id]}
              onChange={(event) => setProtections({ ...protections, [option.id]: event.target.checked })}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT + 14}`}
        className="ordering-lanes"
        role="img"
        aria-label="Checkouts that succeed in each second"
      >
        <rect
          x={PAD + (HANG.fromMs / 1000) * bar}
          y={0}
          width={((HANG.toMs - HANG.fromMs) / 1000) * bar}
          height={HEIGHT}
          className="bulkhead-hang"
        />
        {run.checkoutsPerSecond.map((count, second) => (
          <rect
            // biome-ignore lint/suspicious/noArrayIndexKey: one bar per second of a fixed run.
            key={second}
            x={PAD + second * bar + 3}
            y={HEIGHT - (count / PER_SECOND) * (HEIGHT - 4)}
            width={bar - 6}
            height={(count / PER_SECOND) * (HEIGHT - 4)}
            className={count < PER_SECOND ? "bulkhead-bar short" : "bulkhead-bar"}
          />
        ))}
        {[0, 2, 4, 6, 8, 10].map((second) => (
          <text
            key={second}
            x={PAD + second * bar}
            y={HEIGHT + 11}
            textAnchor="middle"
            className="figure-tick"
          >
            {second} s
          </text>
        ))}
      </svg>
      <p className="hint">Bars: checkouts that succeeded each second. Shaded: recommendations hang.</p>
      <div className="figure-table">
        <table>
          <thead>
            <tr>
              <th scope="col">Requests</th>
              <th scope="col">Served</th>
              <th scope="col">Without extras</th>
              <th scope="col">Failed</th>
            </tr>
          </thead>
          <tbody>
            {row("Checkouts", run.checkout)}
            {row("Product pages", run.product)}
          </tbody>
        </table>
      </div>
      <p className={`widget-verdict ${run.checkout.failed > 0 ? "bad" : "ok"}`} role="status">
        {run.checkout.failed > 0
          ? `${run.checkout.failed} checkouts failed, though payments never had a problem: their threads were all waiting on recommendations.`
          : "Every checkout went through while recommendations hung."}
      </p>
    </div>
  );
}
