import { useState } from "react";
import { REQUESTS_PER_SECOND, rollOut, SERVERS, type Strategy } from "./rollout";

const STRATEGIES: { id: Strategy; label: string }[] = [
  { id: "allAtOnce", label: "All at once" },
  { id: "batches", label: "In batches of 4" },
  { id: "canary", label: "One server first" },
];
const BUGS = [
  { share: 0.3, label: "30% of requests" },
  { share: 0.05, label: "5%" },
  { share: 0.01, label: "1%" },
];

const number = (value: number) => Math.round(value).toLocaleString("en-US");

/** A version with a bug put on 20 servers in three ways, and how many requests it fails. */
export function RolloutWidget() {
  const [strategy, setStrategy] = useState<Strategy>("allAtOnce");
  const [share, setShare] = useState(0.3);
  const result = rollOut(strategy, share);
  return (
    <div className="widget">
      <div className="geo-places">
        <span className="caption">New version goes to the servers</span>
        {STRATEGIES.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className="btn"
            aria-pressed={strategy === id}
            onClick={() => setStrategy(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="geo-places">
        <span className="caption">Its bug fails</span>
        {BUGS.map((bug) => (
          <button
            key={bug.share}
            type="button"
            className="btn"
            aria-pressed={share === bug.share}
            onClick={() => setShare(bug.share)}
          >
            {bug.label}
          </button>
        ))}
      </div>
      <div className="figure-table">
        <table>
          <tbody>
            <tr>
              <th scope="row">Servers with the bug</th>
              <td className="mono">
                {result.exposed} of {SERVERS}
              </td>
            </tr>
            <tr>
              <th scope="row">Noticed after</th>
              <td className="mono">{number(result.secondsToNotice)} s</td>
            </tr>
            <tr>
              <th scope="row">Requests failed until it was gone</th>
              <td className="mono">{number(result.failedRequests)}</td>
            </tr>
            <tr>
              <th scope="row">Rollout time without a bug</th>
              <td className="mono">{result.minutesWhenWell} min</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="hint">
        {number(REQUESTS_PER_SECOND)} requests a second over {SERVERS} servers. A bug shows after 100 failed
        requests, and a minute at the earliest; going back takes a minute. Initial estimates.
      </p>
    </div>
  );
}
