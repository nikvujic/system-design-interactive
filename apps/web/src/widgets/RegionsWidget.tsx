import { useState } from "react";
import { failover, type Setup, WRITES_PER_SECOND } from "./regions";

const SETUPS: { id: Setup; label: string }[] = [
  { id: "backups", label: "One region, with nightly backups copied to another" },
  { id: "asyncStandby", label: "Standby region, replicated asynchronously" },
  { id: "syncStandby", label: "Standby region, replicated synchronously" },
  { id: "activeActive", label: "Both regions serve users (active-active), replicated asynchronously" },
];
const LAGS = [100, 2000];
const TTLS = [30, 300];

function duration(seconds: number): string {
  if (seconds < 120) return `${seconds} s`;
  if (seconds < 7200) return `${Number((seconds / 60).toFixed(1))} min`;
  return `${(seconds / 3600).toFixed(1)} h`;
}

/** What losing the main region costs under a chosen setup: writes lost, downtime and write latency. */
export function RegionsWidget() {
  const [setup, setSetup] = useState<Setup>("backups");
  const [lagMs, setLagMs] = useState(100);
  const [dnsTtlSeconds, setTtl] = useState(30);
  const result = failover({ setup, lagMs, dnsTtlSeconds });
  const asynchronous = setup === "asyncStandby" || setup === "activeActive";
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">How the service runs in two regions</legend>
        {SETUPS.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="regions-setup"
              checked={setup === option.id}
              onChange={() => setSetup(option.id)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <div className="geo-places">
        <span className="caption">Replication lag</span>
        {LAGS.map((lag) => (
          <button
            key={lag}
            type="button"
            className="btn"
            aria-pressed={lagMs === lag}
            disabled={!asynchronous}
            onClick={() => setLagMs(lag)}
          >
            {lag < 1000 ? `${lag} ms` : `${lag / 1000} s`}
          </button>
        ))}
      </div>
      <div className="geo-places">
        <span className="caption">DNS TTL</span>
        {TTLS.map((ttl) => (
          <button
            key={ttl}
            type="button"
            className="btn"
            aria-pressed={dnsTtlSeconds === ttl}
            onClick={() => setTtl(ttl)}
          >
            {duration(ttl)}
          </button>
        ))}
      </div>
      <div className="figure-table">
        <table>
          <tbody>
            <tr>
              <th scope="row">Writes lost (recovery point)</th>
              <td className={result.writesLost > 0 ? "bad" : undefined}>
                {result.writesLost.toLocaleString("en-US")}
              </td>
            </tr>
            <tr>
              <th scope="row">Users cut off for (recovery time)</th>
              <td>{duration(result.downtimeSeconds)}</td>
            </tr>
            <tr>
              <th scope="row">Added to every write</th>
              <td>{result.extraWriteMs} ms</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="hint">
        The main region fails at {WRITES_PER_SECOND} writes a second. Health checks take 60 s to notice it;
        promoting a standby database takes 60 s. Initial estimates.
      </p>
    </div>
  );
}
