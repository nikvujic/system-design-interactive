import type { ScenarioCheck } from "@sdi/engine";
import { type PhasedProblem, phaseTitle, type TargetMetric } from "@sdi/schema";
import { useEffect, useState } from "react";
import { Icon } from "../ui/Icon";
import { RichText } from "../ui/RichText";
import { HelpfulLessons } from "./HelpfulLessons";
import { type CheckOutcome, describeBottleneck, resultHeadline } from "./result";
import { formatLimit, formatTargetValue, TARGET_LABEL } from "./targets";

/** What to show for a target without a value, where "no requests" is not the reason. */
const NOTHING_MEASURED: Partial<Record<TargetMetric, string>> = {
  monthlyCost: "too short to tell",
  jobWaitMs: "no jobs",
  jobErrorRate: "no jobs",
  lateDroppedShare: "no counts",
  resultDelayMs: "no counts",
};

/**
 * The result of Check solution, over the editor. A pass shows the debrief and offers the next problem,
 * or for a phase before the last, says what comes next and offers the next phase;
 * a fail shows each scenario's worst numbers against the targets, the bottleneck, hints and the lessons
 * that help. Escape
 * or "Back to the design" closes it.
 */
export function ResultSheet({
  problem,
  outcome,
  onClose,
  onNext,
}: {
  problem: PhasedProblem;
  outcome: CheckOutcome;
  onClose: () => void;
  /** Opens the next phase, or the next problem; absent after the last problem's last phase. */
  onNext?: () => void;
}) {
  const morePhases = problem.phaseIndex < problem.phaseCount - 1;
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
                Checked on this device · {outcome.result.scenarios.length}{" "}
                {outcome.result.scenarios.length === 1 ? "scenario" : "scenarios"} × {problem.seeds.length}{" "}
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

          {passed && !morePhases && <RichText text={problem.debrief} />}
          {passed && morePhases && (
            <p className="brief-text">
              Phase {problem.phaseIndex + 1} of {problem.phaseCount} done. Next:{" "}
              <b>{phaseTitle(problem, problem.phaseIndex + 1)}</b>. The story moves on with new targets, and
              your design carries over.
            </p>
          )}

          {!passed &&
            problem.hints.slice(0, hints).map((hint, i) => (
              <p key={hint} className="brief-hint">
                <Icon name="hint" small />
                <span>
                  <b>Hint {i + 1}.</b> <RichText text={hint} inline />
                </span>
              </p>
            ))}
          {outcome.kind === "checked" && !passed && <HelpfulLessons ids={problem.lessons} />}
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
                {morePhases ? "Next phase" : "Next problem"}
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
    <div className={scenario.targets.length > 3 ? "result-row many" : "result-row"}>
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
              {target.value === undefined
                ? (NOTHING_MEASURED[target.metric] ?? "no requests")
                : formatTargetValue(target.metric, target.value)}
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
