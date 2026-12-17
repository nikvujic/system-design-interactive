import { useState } from "react";
import { EXPECTED_BALANCE, interleave, type Protection } from "./lost-update";

const PROTECTIONS: { id: Protection; label: string }[] = [
  { id: "none", label: "Read, then write (no protection)" },
  { id: "atomic", label: "Atomic update in the database" },
  { id: "lock", label: "Lock the row while reading (SELECT … FOR UPDATE)" },
  { id: "version", label: "Write only if unchanged (version check)" },
];

/**
 * Two transactions adding to one balance at the same moment, played one event at a time under the
 * chosen protection, with the stored balance after each event.
 */
export function LostUpdateWidget() {
  const [protection, setProtection] = useState<Protection>("none");
  const events = interleave(protection);
  const [shown, setShown] = useState(1);
  const visible = events.slice(0, shown);
  const finished = shown >= events.length;
  const final = events.at(-1)!.stored;
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">A adds 50 and B adds 20 to a balance of 100, at the same moment</legend>
        {PROTECTIONS.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="protection"
              checked={protection === option.id}
              onChange={() => {
                setProtection(option.id);
                setShown(1);
              }}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <ol className="txn-timeline">
        {visible.map((event) => (
          <li key={`${event.by}:${event.action}`} className={`txn-event by-${event.by.toLowerCase()}`}>
            <span className="txn-who">{event.by}</span>
            <span>
              {event.action}
              {event.note && <small className="txn-note">{event.note}</small>}
            </span>
            <span className="figure-readout">{event.stored}</span>
          </li>
        ))}
      </ol>
      {finished ? (
        <p className={final === EXPECTED_BALANCE ? "widget-verdict ok" : "widget-verdict bad"} role="status">
          Final balance {final}; it should be {EXPECTED_BALANCE}.
          {final === EXPECTED_BALANCE ? " Both updates kept." : ` A's +50 was lost.`}
        </p>
      ) : (
        <button type="button" className="btn" onClick={() => setShown(shown + 1)}>
          Next step
        </button>
      )}
    </div>
  );
}
