import { useState } from "react";
import { DESCRIBE, hadProblems, type Plan, playMigration } from "./migration";

const PLANS: { id: Plan; label: string }[] = [
  { id: "renameInPlace", label: "Rename the column, then deploy the new app" },
  { id: "expandContract", label: "Expand, migrate, contract: add, dual-write, backfill, switch reads, drop" },
  { id: "noBackfill", label: "Expand and contract, but skip the backfill" },
  { id: "earlyBackfill", label: "Expand and contract, backfilling before the app writes both columns" },
];

/**
 * Renaming a column while the app keeps running, under a chosen plan, one state at a time: the
 * table's columns, the app versions running, and what goes wrong for users in that state.
 */
export function MigrationWidget() {
  const [plan, setPlan] = useState<Plan>("renameInPlace");
  const [shown, setShown] = useState(1);
  const steps = playMigration(plan);
  const finished = shown >= steps.length;
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">How to rename name to display_name</legend>
        {PLANS.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="migration-plan"
              checked={plan === option.id}
              onChange={() => {
                setPlan(option.id);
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
            key={step.action}
            className={`txn-event ${step.problems.length > 0 ? "migration-bad" : "migration-ok"}`}
          >
            <span className="txn-who">{step.problems.length > 0 ? "!" : "✓"}</span>
            <span>
              {step.action}
              <small className="txn-note">
                Table: {step.columns.join(", ")} · Running:{" "}
                {step.running.map((version) => `${version} (${DESCRIBE[version]})`).join(", ")}
              </small>
              {step.problems.map((problem) => (
                <small key={problem} className="txn-note migration-problem">
                  {problem}
                </small>
              ))}
            </span>
          </li>
        ))}
      </ol>
      {finished ? (
        <p className={`widget-verdict ${hadProblems(steps) ? "bad" : "ok"}`} role="status">
          {hadProblems(steps)
            ? "Users saw errors or wrong names during the migration."
            : "Every version that ran could read and write what it needed, at every step."}
        </p>
      ) : (
        <button type="button" className="btn" onClick={() => setShown(shown + 1)}>
          Next step
        </button>
      )}
    </div>
  );
}
