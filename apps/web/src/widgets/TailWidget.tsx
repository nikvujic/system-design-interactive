import { useState } from "react";
import { HEDGE_EXTRA_LOAD, slowPageShare } from "./tail";

const CHANCES = [0.001, 0.01, 0.05];
const percent = (share: number) => `${Number((share * 100).toFixed(share < 0.1 ? 1 : 0))}%`;

/**
 * A page that waits on many backends: how many backends, how often each is slow, and whether slow
 * calls are hedged, against the share of pages that come out slow.
 */
export function TailWidget() {
  const [fanout, setFanout] = useState(1);
  const [chance, setChance] = useState(0.01);
  const [hedged, setHedged] = useState(false);
  const share = slowPageShare(fanout, chance, hedged);
  return (
    <div className="widget">
      <label className="widget-slider">
        <span className="caption">
          Backends each page waits on: <b>{fanout}</b>
        </span>
        <input
          type="range"
          min={1}
          max={100}
          value={fanout}
          onChange={(event) => setFanout(Number(event.target.value))}
        />
      </label>
      <div className="geo-places">
        <span className="caption">Each backend is slow</span>
        {CHANCES.map((option) => (
          <button
            key={option}
            type="button"
            className="btn"
            aria-pressed={chance === option}
            onClick={() => setChance(option)}
          >
            {percent(option)} of the time
          </button>
        ))}
      </div>
      <label className="widget-check">
        <input type="checkbox" checked={hedged} onChange={(event) => setHedged(event.target.checked)} />
        <span className="caption">
          Hedge: send a second copy of any call not answered by the 95th percentile
        </span>
      </label>
      <div className="budget-bar" role="img" aria-label={`${percent(share)} of pages are slow`}>
        <div className="budget-fill" style={{ width: `${Math.min(100, share * 100)}%` }} />
      </div>
      <p className={`widget-verdict ${share > 0.05 ? "bad" : "ok"}`} role="status">
        {percent(share)} of pages wait on at least one slow answer
        {fanout > 1 ? `, though each backend is slow only ${percent(chance)} of the time.` : "."}
      </p>
      {hedged && (
        <p className="hint">The price: about {percent(HEDGE_EXTRA_LOAD)} more calls to the backends.</p>
      )}
    </div>
  );
}
