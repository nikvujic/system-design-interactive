import { useState } from "react";
import { HOT_SHARE, LOOKUPS_PER_SECOND, NODE_CAPACITY, spreadLoad } from "./hot-key";
import { Stepper } from "./Stepper";

const number = (value: number) => Math.round(value).toLocaleString("en-US");

/** Lookups on each node of a spread-out cache, with one key read far more than the rest. */
export function HotKeyWidget() {
  const [nodes, setNodes] = useState(5);
  const [copies, setCopies] = useState(1);
  const [keptLocally, setKeptLocally] = useState(false);
  const load = spreadLoad(nodes, copies, keptLocally);
  const row = (name: string, count: number, lookups: number) => (
    <tr>
      <th scope="row">{name}</th>
      <td className="mono">{count}</td>
      <td className={lookups > NODE_CAPACITY ? "mono bad" : "mono"}>{number(lookups)}/s each</td>
    </tr>
  );
  return (
    <div className="widget">
      <Stepper label="Cache nodes" value={nodes} min={5} max={20} onChange={setNodes} />
      <Stepper label="Copies of the hot key" value={copies} min={1} max={4} onChange={setCopies} />
      <label className="widget-check">
        <input
          type="checkbox"
          checked={keptLocally}
          onChange={(event) => setKeptLocally(event.target.checked)}
        />
        <span>App servers keep the hot key themselves for 1 second</span>
      </label>
      <div className="figure-table">
        <table>
          <thead>
            <tr>
              <th scope="col">Nodes</th>
              <th scope="col">How many</th>
              <th scope="col">Lookups</th>
            </tr>
          </thead>
          <tbody>
            {row("With the hot key", load.holders, load.hottest)}
            {row("Without it", nodes - load.holders, load.others)}
          </tbody>
        </table>
      </div>
      <p className={`widget-verdict ${load.overloaded ? "bad" : "ok"}`} role="status">
        {load.overloaded
          ? `Overloaded: a node answers at most ${number(NODE_CAPACITY)} lookups a second.`
          : "Every node keeps up."}
      </p>
      <p className="hint">
        {number(LOOKUPS_PER_SECOND)} lookups a second in all, {HOT_SHARE * 100}% of them for one key. Initial
        estimates.
      </p>
    </div>
  );
}
