import { useState } from "react";
import { type Approach, type Failure, failureApplies, type Outcome, outcome, playOut } from "./outbox";

const APPROACHES: { id: Approach; label: string }[] = [
  { id: "writeThenPublish", label: "Save the order, then publish the event" },
  { id: "publishThenWrite", label: "Publish the event, then save the order" },
  { id: "outbox", label: "Save the order and an outbox row together; a relay publishes" },
];

const FAILURES: { id: Failure; label: string }[] = [
  { id: "none", label: "Nothing fails" },
  { id: "crash", label: "The order service crashes after its first step" },
  { id: "queueDown", label: "The queue refuses messages for a while" },
  { id: "relayCrash", label: "The relay crashes after publishing, before marking the row sent" },
];

const ACTOR: Record<"service" | "relay" | "queue", string> = { service: "S", relay: "R", queue: "Q" };

const VERDICT: Record<Outcome, { text: string; ok: boolean }> = {
  consistent: { text: "The database and the other services agree.", ok: true },
  orderWithoutEvent: { text: "An order exists that no other service will ever hear about.", ok: false },
  eventWithoutOrder: { text: "Other services act on an order that does not exist.", ok: false },
  duplicateEvent: {
    text: "Nothing is lost, but the event arrived twice: harmless only if consumers ignore repeats.",
    ok: true,
  },
};

/**
 * Placing one order under a chosen way of saving it and announcing it, with a chosen failure,
 * played one step at a time, with what exists after each step and the verdict at the end.
 */
export function OutboxWidget() {
  const [approach, setApproach] = useState<Approach>("writeThenPublish");
  const [failure, setFailure] = useState<Failure>("none");
  const [shown, setShown] = useState(1);
  const steps = playOut(approach, failure);
  const finished = shown >= steps.length;
  const verdict = VERDICT[outcome(steps)];
  const restart = () => setShown(1);
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">How the order service saves and announces an order</legend>
        {APPROACHES.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="outbox-approach"
              checked={approach === option.id}
              onChange={() => {
                setApproach(option.id);
                if (!failureApplies(option.id, failure)) setFailure("none");
                restart();
              }}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="widget-choices">
        <legend className="caption">What goes wrong</legend>
        {FAILURES.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="outbox-failure"
              checked={failure === option.id}
              disabled={!failureApplies(approach, option.id)}
              onChange={() => {
                setFailure(option.id);
                restart();
              }}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <ol className="txn-timeline">
        {steps.slice(0, shown).map((step) => (
          <li key={`${step.by}:${step.action}`} className={`txn-event by-${step.by}`}>
            <span className="txn-who" title={step.by}>
              {ACTOR[step.by]}
            </span>
            <span>
              {step.action}
              {step.note && <small className="txn-note">{step.note}</small>}
            </span>
            <span className="figure-readout outbox-state">
              order {step.orderSaved ? "✓" : "–"} · events {step.eventsSent}
            </span>
          </li>
        ))}
      </ol>
      {finished ? (
        <p className={verdict.ok ? "widget-verdict ok" : "widget-verdict bad"} role="status">
          {verdict.text}
        </p>
      ) : (
        <button type="button" className="btn" onClick={() => setShown(shown + 1)}>
          Next step
        </button>
      )}
      <p className="caption">S: order service · R: outbox relay · Q: message queue</p>
    </div>
  );
}
