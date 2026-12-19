import { useState } from "react";
import {
  CONNECTIONS_PER_SERVER,
  deliver,
  GIGABITS_PER_SERVER,
  READABLE_PER_SECOND,
  SENDS_PER_SERVER,
} from "./live-comments";

const VIEWERS = [1_000, 100_000, 1_000_000];
const RATES = [1, 50, 500];
const LIMIT = { connections: "connections", sends: "messages", data: "data" };

const number = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 1 });
const bandwidth = (gigabits: number) =>
  gigabits >= 1 ? `${number(gigabits)} Gbit/s` : `${number(gigabits * 1000)} Mbit/s`;

/** The cost of pushing a stream's comments to all its viewers, with batching and showing only some. */
export function LiveCommentsWidget() {
  const [viewers, setViewers] = useState(1_000_000);
  const [rate, setRate] = useState(500);
  const [batched, setBatched] = useState(false);
  const [sampled, setSampled] = useState(false);
  const result = deliver(viewers, rate, batched, sampled);
  const choice = (label: string, values: number[], value: number, set: (v: number) => void) => (
    <div className="geo-places">
      <span className="caption">{label}</span>
      {values.map((v) => (
        <button key={v} type="button" className="btn" aria-pressed={value === v} onClick={() => set(v)}>
          {number(v)}
        </button>
      ))}
    </div>
  );
  return (
    <div className="widget">
      {choice("Viewers", VIEWERS, viewers, setViewers)}
      {choice("Comments a second", RATES, rate, setRate)}
      <label className="widget-check">
        <input type="checkbox" checked={batched} onChange={(event) => setBatched(event.target.checked)} />
        <span>Push once a second, with all new comments in one message</span>
      </label>
      <label className="widget-check">
        <input type="checkbox" checked={sampled} onChange={(event) => setSampled(event.target.checked)} />
        <span>Show each viewer at most {READABLE_PER_SECOND} comments a second</span>
      </label>
      <div className="figure-table">
        <table>
          <tbody>
            <tr>
              <th scope="row">Messages pushed</th>
              <td className="mono">{number(result.sendsPerSecond)}/s</td>
            </tr>
            <tr>
              <th scope="row">Data sent</th>
              <td className="mono">{bandwidth(result.gigabitsPerSecond)}</td>
            </tr>
            <tr>
              <th scope="row">Connection servers</th>
              <td className={result.limitedBy === "connections" ? "mono" : "mono bad"}>
                {number(result.servers)}, for the {LIMIT[result.limitedBy]}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="hint">
        One server holds {number(CONNECTIONS_PER_SERVER)} connections, pushes {number(SENDS_PER_SERVER)}{" "}
        messages a second and sends {GIGABITS_PER_SERVER} Gbit/s; a comment is 200 bytes. Initial estimates.
      </p>
    </div>
  );
}
