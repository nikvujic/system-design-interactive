import { useState } from "react";
import { quorum } from "./quorum";

/** Names for up to seven replicas, as list keys. */
const REPLICAS = ["r1", "r2", "r3", "r4", "r5", "r6", "r7"];

/** A labelled number with − and + buttons, kept within its range. */
function Stepper(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const { label, value, min, max, onChange } = props;
  return (
    <div className="widget-stepper">
      <span className="caption">{label}</span>
      <button
        type="button"
        className="icon-btn"
        aria-label={`Fewer: ${label}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <b className="widget-stepper-value" aria-live="polite">
        {value}
      </b>
      <button
        type="button"
        className="icon-btn"
        aria-label={`More: ${label}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  );
}

/**
 * Replicas in a row: the latest write reached the first W, and a read asks the last R, the worst
 * case for overlap. Replicas in both are marked, so whether R + W > N holds is visible.
 */
export function QuorumWidget() {
  const [n, setN] = useState(3);
  const [w, setW] = useState(1);
  const [r, setR] = useState(1);
  const outcome = quorum(n, w, r);
  const setReplicas = (next: number) => {
    setN(next);
    setW(Math.min(w, next));
    setR(Math.min(r, next));
  };
  return (
    <div className="widget">
      <div className="widget-controls">
        <Stepper label="Replicas (N)" value={n} min={1} max={7} onChange={setReplicas} />
        <Stepper label="Write waits for (W)" value={w} min={1} max={n} onChange={setW} />
        <Stepper label="Read asks (R)" value={r} min={1} max={n} onChange={setR} />
      </div>
      <ol className="quorum-row" aria-label="Replicas">
        {REPLICAS.slice(0, n).map((name, i) => {
          const written = i < w;
          const read = i >= n - r;
          const label =
            written && read
              ? "new value, read"
              : written
                ? "new value"
                : read
                  ? "old value, read"
                  : "old value";
          return (
            <li
              key={name}
              className={`quorum-replica${written ? " written" : ""}${read ? " read" : ""}`}
              title={label}
            >
              <span>{written ? "v2" : "v1"}</span>
              <small>{read ? "read" : ""}</small>
            </li>
          );
        })}
      </ol>
      <p className={outcome.readsSeeLatestWrite ? "widget-verdict ok" : "widget-verdict bad"} role="status">
        {outcome.readsSeeLatestWrite
          ? `R + W = ${r + w} > ${n}: every read reaches at least ${outcome.overlap} replica${outcome.overlap === 1 ? "" : "s"} with the latest write.`
          : `R + W = ${r + w} is not above ${n}: a read can ask only replicas that missed the latest write.`}
      </p>
      <p className="hint">
        Writes still succeed with {outcome.writesSurvive} replica{outcome.writesSurvive === 1 ? "" : "s"}{" "}
        down; reads with {outcome.readsSurvive} down.
      </p>
    </div>
  );
}
