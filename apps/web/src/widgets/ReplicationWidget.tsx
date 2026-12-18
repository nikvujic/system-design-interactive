import { useState } from "react";
import { type ReplicationMode, replicate, staleFollowers } from "./replica-lag";

const MODES: { id: ReplicationMode; label: string }[] = [
  { id: "async", label: "Asynchronous: confirm once the leader has it" },
  { id: "semiSync", label: "Semi-synchronous: wait for one follower" },
  { id: "sync", label: "Synchronous: wait for every follower" },
];
const READ_DELAYS = [0, 50, 500];
const LEADER_COMMIT_MS = 2;
const WIDTH = 260;
const ROW = 22;
const LABEL = 62;

/**
 * A comment written to a leader with two followers, one nearby and one far away (optionally under
 * load): when the write is confirmed, when each follower has it, and whether the author's read a
 * moment later finds it.
 */
export function ReplicationWidget() {
  const [mode, setMode] = useState<ReplicationMode>("async");
  const [busy, setBusy] = useState(false);
  const [readAfter, setReadAfter] = useState(0);
  const [fromLeader, setFromLeader] = useState(false);
  const lags = [10, busy ? 2000 : 60];
  const write = replicate(mode, lags, LEADER_COMMIT_MS);
  const stale = fromLeader ? [] : staleFollowers(write, readAfter);
  const readAt = write.confirmedAtMs + readAfter;
  const end = Math.max(...write.appliedAtMs, readAt) * 1.08;
  const x = (ms: number) => LABEL + (ms / end) * (WIDTH - LABEL - 4);
  const rows = [
    { name: "Leader", at: LEADER_COMMIT_MS },
    { name: "Follower 1", at: write.appliedAtMs[0]! },
    { name: "Follower 2", at: write.appliedAtMs[1]! },
  ];
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">Replication</legend>
        {MODES.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="replication"
              checked={mode === option.id}
              onChange={() => setMode(option.id)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <label className="widget-check">
        <input type="checkbox" checked={busy} onChange={(event) => setBusy(event.target.checked)} />
        <span className="caption">Follower 2 is under load (2 s behind)</span>
      </label>
      <label className="widget-check">
        <input
          type="checkbox"
          checked={fromLeader}
          onChange={(event) => setFromLeader(event.target.checked)}
        />
        <span className="caption">The author reads from the leader (read-your-writes)</span>
      </label>
      <div className="geo-places">
        <span className="caption">The author reloads</span>
        {READ_DELAYS.map((delay) => (
          <button
            key={delay}
            type="button"
            className="btn"
            aria-pressed={readAfter === delay}
            onClick={() => setReadAfter(delay)}
          >
            {delay === 0 ? "at once" : `after ${delay} ms`}
          </button>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${WIDTH} ${ROW * rows.length + 14}`}
        className="replication-timeline"
        role="img"
        aria-label="When the leader and each follower have the comment"
      >
        {rows.map((row, i) => (
          <g key={row.name}>
            <text x={0} y={i * ROW + 14} className="figure-tick">
              {row.name}
            </text>
            <line
              x1={LABEL}
              x2={WIDTH - 4}
              y1={i * ROW + 10}
              y2={i * ROW + 10}
              className="replication-track"
            />
            <line
              x1={LABEL}
              x2={x(row.at)}
              y1={i * ROW + 10}
              y2={i * ROW + 10}
              className="replication-waiting"
            />
            <circle cx={x(row.at)} cy={i * ROW + 10} r={4} className="replication-applied" />
          </g>
        ))}
        <line
          x1={x(write.confirmedAtMs)}
          x2={x(write.confirmedAtMs)}
          y1={0}
          y2={ROW * rows.length}
          className="replication-confirmed"
        />
        <line x1={x(readAt)} x2={x(readAt)} y1={0} y2={ROW * rows.length} className="replication-read" />
        <text
          x={x(write.confirmedAtMs) + (x(write.confirmedAtMs) > WIDTH * 0.7 ? -2 : 2)}
          y={ROW * rows.length + 11}
          textAnchor={x(write.confirmedAtMs) > WIDTH * 0.7 ? "end" : "start"}
          className="figure-tick"
        >
          confirmed
        </text>
      </svg>
      <p className="hint">
        Dots: when each machine has the comment. Solid line: the author is told it was saved. Dashed line: the
        reload.
      </p>
      <p className="widget-verdict ok">The author waits {write.confirmedAtMs} ms for the confirmation.</p>
      <p className={`widget-verdict ${stale.length > 0 ? "bad" : "ok"}`} role="status">
        {fromLeader
          ? "The reload goes to the leader, which always has the comment."
          : stale.length === 0
            ? "Both followers have the comment by the time of the reload."
            : stale.length === 2
              ? "Neither follower has the comment yet at the reload: a reload sent to either shows the page without it."
              : `Follower ${stale[0]! + 1} still lacks the comment at the reload: a reload sent to it shows the page without it.`}
      </p>
    </div>
  );
}
