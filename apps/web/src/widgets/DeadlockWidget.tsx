import { useState } from "react";
import { deadlocked, type LockOrder, playTransfers } from "./deadlock";

const ORDERS: { id: LockOrder; label: string }[] = [
  { id: "asWritten", label: "The account the money comes from first" },
  { id: "lowerFirst", label: "Lower account number first" },
];

/** Two transfers that need the same two accounts, one step at a time, with who holds which lock. */
export function DeadlockWidget() {
  const [order, setOrder] = useState<LockOrder>("asWritten");
  const [shown, setShown] = useState(1);
  const steps = playTransfers(order);
  const finished = shown >= steps.length;
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">Which account a transfer locks first</legend>
        {ORDERS.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="lock-order"
              checked={order === option.id}
              onChange={() => {
                setOrder(option.id);
                setShown(1);
              }}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <ol className="txn-timeline">
        {steps.slice(0, shown).map((step) => (
          <li
            key={`${step.by}:${step.action}`}
            className={`txn-event ${step.by === "X" ? "by-a" : step.by === "Y" ? "by-b" : ""}`}
          >
            <span className="txn-who">{step.by === "Database" ? "DB" : step.by}</span>
            <span>{step.action}</span>
            <span className="figure-readout">
              1: {step.held[1] ?? "free"} · 2: {step.held[2] ?? "free"}
            </span>
          </li>
        ))}
      </ol>
      {finished ? (
        <p className={`widget-verdict ${deadlocked(steps) ? "bad" : "ok"}`} role="status">
          {deadlocked(steps) ? "X is done. Y was ended and has to start again." : "Both transfers are done."}
        </p>
      ) : (
        <button type="button" className="btn" onClick={() => setShown(shown + 1)}>
          Next step
        </button>
      )}
      <p className="caption">On the right: who holds the lock on account 1 and on account 2</p>
    </div>
  );
}
