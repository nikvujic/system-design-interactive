import { useState } from "react";
import {
  type Cluster,
  copy,
  dropped,
  elect,
  MAJORITY,
  newCluster,
  running,
  toggle,
  write,
} from "./consensus";

/** What the cluster can do now, and what users can rely on. */
function verdict(cluster: Cluster): { text: string; bad: boolean } {
  const up = running(cluster);
  if (cluster.leader === undefined)
    return up < MAJORITY
      ? {
          text: `Only ${up} of 5 machines run, so there can be no election and no write. What was confirmed is safe.`,
          bad: true,
        }
      : { text: "No leader: writes wait until the machines that run elect one.", bad: true };
  const { log } = cluster.machines[cluster.leader]!;
  const waiting = log.length - cluster.confirmed.length;
  if (waiting > 0)
    return up < MAJORITY
      ? {
          text: `The leader reaches too few machines to confirm anything: ${up} of 5, and it needs ${MAJORITY}.`,
          bad: true,
        }
      : { text: `${log.slice(-waiting).join(", ")} not confirmed yet: copy the log first.`, bad: false };
  return {
    text:
      log.length === 0 ? "Nothing written yet." : "The leader's whole log is on a majority and confirmed.",
    bad: false,
  };
}

/**
 * Five machines that keep one log through a leader. The reader writes, has the leader copy its log, stops and
 * starts machines and holds elections, and sees which writes survive.
 */
export function ConsensusWidget() {
  const [cluster, setCluster] = useState(newCluster);
  const { leader, machines, confirmed } = cluster;
  const { text, bad } = verdict(cluster);
  const lost = dropped(cluster);
  // A row has room for eight entries, and each write has a letter of its own.
  const full = leader !== undefined && (machines[leader]!.log.length >= 8 || cluster.written.length >= 26);
  return (
    <div className="widget">
      <div className="widget-buttons">
        <button
          type="button"
          className="btn"
          disabled={leader === undefined || full}
          onClick={() => setCluster(write(cluster))}
        >
          Write
        </button>
        <button
          type="button"
          className="btn"
          disabled={leader === undefined}
          onClick={() => setCluster(copy(cluster))}
        >
          Copy the log
        </button>
        <button
          type="button"
          className="btn"
          disabled={leader !== undefined || running(cluster) < MAJORITY}
          onClick={() => setCluster(elect(cluster))}
        >
          Elect
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setCluster(newCluster())}>
          Start over
        </button>
      </div>
      <ol className="consensus-machines" aria-label="Machines and their logs">
        {machines.map((machine, i) => {
          const name = `Machine ${i + 1}`;
          return (
            <li key={name} className={machine.up ? "" : "down"}>
              <span className="consensus-name">
                {name}
                <span className="caption">
                  {machine.up ? (i === leader ? `leader, term ${cluster.term}` : "follower") : "stopped"}
                </span>
              </span>
              <span className="consensus-log">
                {machine.log.length === 0 && <span className="caption">empty</span>}
                {machine.log.map((value, at) => {
                  const safe = confirmed[at] === value;
                  return (
                    <span
                      key={value}
                      className={safe ? "consensus-entry safe" : "consensus-entry"}
                      title={safe ? `${value}, confirmed` : `${value}, not confirmed`}
                    >
                      {value}
                    </span>
                  );
                })}
              </span>
              <button
                type="button"
                className="btn"
                aria-label={`${machine.up ? "Stop" : "Start"} machine ${i + 1}`}
                onClick={() => setCluster(toggle(cluster, i))}
              >
                {machine.up ? "Stop" : "Start"}
              </button>
            </li>
          );
        })}
      </ol>
      <p className="hint">
        Letters are writes, in log order. Filled ones are confirmed, dashed ones are not.
      </p>
      <p className={`widget-verdict ${bad ? "bad" : "ok"}`} role="status">
        {text}
      </p>
      {lost.length > 0 && (
        <p className="hint">Not in the leader's log, and never confirmed to a user: {lost.join(", ")}.</p>
      )}
    </div>
  );
}
