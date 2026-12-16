import type { ScenarioCheck } from "@sdi/engine";
import type { Problem } from "@sdi/schema";
import { useEffect, useState } from "react";
import { Icon } from "../ui/Icon";
import { type CheckOutcome, describeBottleneck, resultHeadline } from "./result";
import { formatLimit, formatTargetValue, TARGET_LABEL } from "./targets";

/**
 * The result of Check solution, over the editor. A pass shows the debrief and offers the next problem;
 * a fail shows each scenario's worst numbers against the targets, the bottleneck, and a hint. Escape
 * or "Back to the design" closes it.
 */
export function ResultSheet({
  problem,
  outcome,
  onClose,
  onNext,
}: {
  problem: Problem;
  outcome: CheckOutcome;
  onClose: () => void;
  /** Opens the next problem; absent for the last one. */
  onNext?: () => void;
}) {
  const [hints, setHints] = useState(0);
  useEffect(() => {
    // Caught first, before the editor's own shortcuts: while the sheet is open, keys must not change
    // the design behind it (undo, Delete, play). Escape closes it; Tab and Enter work inside it.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key !== "Tab" && event.key !== "Enter") event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  const passed = outcome.kind === "checked" && outcome.result.passed;
  const failedWithBottleneck =
    outcome.kind === "checked" ? outcome.result.scenarios.find((s) => !s.passed && s.bottleneck) : undefined;

  return (
    <div className="scrim">
      <section className="sheet" role="dialog" aria-modal="true" aria-labelledby="result-title">
        <header className="sheet-head">
          <div className="sheet-meta">
            {passed ? (
              <span className="badge ok">
                <Icon name="check" small /> Passed
              </span>
            ) : (
              <span className="badge danger">
                <Icon name="x" small /> Not passing yet
              </span>
            )}
            <span className="spacer" />
            {outcome.kind === "checked" && (
              <span className="caption">
                Checked on this device · {outcome.result.scenarios.length} scenarios × {problem.seeds.length}{" "}
                seeds
              </span>
            )}
          </div>
          <h2 id="result-title" className="brief-title">
            {outcome.kind === "rules"
              ? "The design changes something the problem sets"
              : outcome.kind === "invalid"
                ? "The design can't run yet"
                : outcome.kind === "failed"
                  ? "The check could not finish"
                  : resultHeadline(outcome.result)}
          </h2>
        </header>

        <div className="sheet-body">
          {outcome.kind !== "checked" ? (
            <ul className="hint" style={{ paddingLeft: 16, margin: 0 }}>
              {(outcome.kind === "rules"
                ? outcome.violations
                : outcome.kind === "invalid"
                  ? outcome.problems
                  : [outcome.message]
              ).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            outcome.result.scenarios.map((scenario) => (
              <ScenarioRow key={scenario.name} scenario={scenario} seeds={problem.seeds.length} />
            ))
          )}

          {failedWithBottleneck?.bottleneck && (
            <div className="bottleneck-box">
              <span className="badge danger">
                <Icon name="fail" small /> Bottleneck
              </span>{" "}
              <b>{failedWithBottleneck.bottleneck.nodeId}</b>
              <span className="faint"> · in {failedWithBottleneck.name.toLowerCase()}</span>
              <p className="brief-text" style={{ margin: "6px 0 0" }}>
                {describeBottleneck(failedWithBottleneck.bottleneck)}
              </p>
            </div>
          )}

          {passed &&
            problem.debrief.split("\n\n").map((paragraph) => (
              <p key={paragraph} className="brief-text">
                {paragraph}
              </p>
            ))}

          {!passed &&
            problem.hints.slice(0, hints).map((hint, i) => (
              <p key={hint} className="brief-hint">
                <Icon name="hint" small />
                <span>
                  <b>Hint {i + 1}.</b> {hint}
                </span>
              </p>
            ))}
        </div>

        <footer className="sheet-foot">
          {!passed && hints < problem.hints.length && (
            <button type="button" className="link-button learn" onClick={() => setHints(hints + 1)}>
              <Icon name="hint" small /> Show hint {hints + 1} of {problem.hints.length}
            </button>
          )}
          <span className="spacer" />
          {passed && onNext ? (
            <>
              <button type="button" className="btn" onClick={onClose}>
                Keep editing
              </button>
              <button type="button" className="btn btn-primary" onClick={onNext}>
                Next problem
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Back to the design
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}

function ScenarioRow({ scenario, seeds }: { scenario: ScenarioCheck; seeds: number }) {
  return (
    <div className="result-row">
      <span className={scenario.passed ? "sd-ok" : "sd-danger"}>
        <Icon name={scenario.passed ? "check" : "x"} />
      </span>
      <div>
        <b>{scenario.name}</b>
        <div className="caption">{seeds > 1 ? `worst of ${seeds} seeds` : "one seed"}</div>
      </div>
      <div className="result-targets">
        {scenario.targets.map((target) => (
          <div key={target.metric} className={target.met ? "result-target" : "result-target missed"}>
            <span className="mono">
              {target.value === undefined ? "no requests" : formatTargetValue(target.metric, target.value)}
            </span>
            <span className="caption">
              {TARGET_LABEL[target.metric]} {formatLimit(target)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
