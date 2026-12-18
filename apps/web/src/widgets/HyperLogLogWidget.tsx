import { useMemo, useState } from "react";
import { countVisitors } from "./hyperloglog";

const LISTENERS = [1_000, 100_000, 1_000_000];
const REGISTER_BITS = [4, 6, 8, 10, 12];

function bytes(value: number): string {
  if (value >= 1_000_000)
    return `${(value / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 1 })} MB`;
  if (value >= 1_000) return `${(value / 1_000).toLocaleString("en-US", { maximumFractionDigits: 1 })} kB`;
  return `${value} bytes`;
}

/** A HyperLogLog counting different listeners: its estimate, its error and its size next to an exact list. */
export function HyperLogLogWidget() {
  const [listeners, setListeners] = useState(100_000);
  const [bits, setBits] = useState(4);
  const result = useMemo(() => countVisitors(listeners, bits, 2), [listeners, bits]);
  const standardError = 1.04 / Math.sqrt(2 ** bits);
  return (
    <div className="widget">
      <div className="geo-places">
        <span className="caption">Different listeners</span>
        {LISTENERS.map((v) => (
          <button
            key={v}
            type="button"
            className="btn"
            aria-pressed={listeners === v}
            onClick={() => setListeners(v)}
          >
            {v.toLocaleString("en-US")}
          </button>
        ))}
      </div>
      <div className="geo-places">
        <span className="caption">Registers</span>
        {REGISTER_BITS.map((b) => (
          <button key={b} type="button" className="btn" aria-pressed={bits === b} onClick={() => setBits(b)}>
            {(2 ** b).toLocaleString("en-US")}
          </button>
        ))}
      </div>
      <div className="figure-table">
        <table>
          <tbody>
            <tr>
              <td>Exact count</td>
              <td className="mono">{result.exact.toLocaleString("en-US")}</td>
              <td className="faint">list of ids: {bytes(result.exactBytes)}</td>
            </tr>
            <tr>
              <td>Sketch estimate</td>
              <td className="mono">{Math.round(result.estimate).toLocaleString("en-US")}</td>
              <td className="faint">sketch: {bytes(result.sketchBytes)}</td>
            </tr>
            <tr>
              <td>Off by</td>
              <td className="mono">{(result.error * 100).toFixed(1)}%</td>
              <td className="faint">typical: {(standardError * 100).toFixed(1)}%</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className={`widget-verdict ${result.error < 0.03 ? "ok" : "bad"}`} role="status">
        {result.error < 0.03
          ? "Within 3% of the real count."
          : "More than 3% off: with few registers, one unlucky hash moves the estimate a lot."}
      </p>
      <p className="hint">Every listener played twice; the sketch counted each of them once.</p>
    </div>
  );
}
