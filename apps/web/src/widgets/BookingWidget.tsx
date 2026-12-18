import { useState } from "react";
import { type Approach, doubleBooked, playBooking } from "./booking";

const APPROACHES: { id: Approach; label: string }[] = [
  { id: "checkThenInsert", label: "Check that the seat is free, then insert a booking" },
  { id: "uniqueConstraint", label: "The same, with a unique constraint on the seat" },
  { id: "conditionalUpdate", label: "One conditional update that claims the seat only if it is free" },
];

/** Two fans booking the last seat at once, one step at a time, ending with who holds it. */
export function BookingWidget() {
  const [approach, setApproach] = useState<Approach>("checkThenInsert");
  const [shown, setShown] = useState(1);
  const steps = playBooking(approach);
  const finished = shown >= steps.length;
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">How the booking service writes a booking</legend>
        {APPROACHES.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="booking-approach"
              checked={approach === option.id}
              onChange={() => {
                setApproach(option.id);
                setShown(1);
              }}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <ol className="txn-timeline">
        {steps.slice(0, shown).map((step) => (
          <li key={`${step.by}:${step.action}`} className={`txn-event by-${step.by.toLowerCase()}`}>
            <span className="txn-who">{step.by}</span>
            <span>
              {step.action}
              {step.note && <small className="txn-note">{step.note}</small>}
            </span>
            <span className="figure-readout">
              seat 7: {step.holders.length === 0 ? "free" : step.holders.join(" and ")}
            </span>
          </li>
        ))}
      </ol>
      {finished ? (
        <p className={`widget-verdict ${doubleBooked(steps) ? "bad" : "ok"}`} role="status">
          {doubleBooked(steps)
            ? "Two fans were told seat 7 is theirs."
            : "One fan has seat 7, and the other is told it is gone."}
        </p>
      ) : (
        <button type="button" className="btn" onClick={() => setShown(shown + 1)}>
          Next step
        </button>
      )}
      <p className="caption">A and B: the booking service handling fan A and fan B</p>
    </div>
  );
}
