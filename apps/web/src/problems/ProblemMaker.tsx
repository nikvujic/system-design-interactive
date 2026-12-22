import type { Design, Problem } from "@sdi/schema";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { TargetFields } from "../design/OwnTargets";
import { Icon } from "../ui/Icon";
import { failureChoices, type ProblemDraft, problemFromDraft, provenBy } from "./author-problem";
import { useOwnProblems } from "./own-problems";
import { downloadProblem } from "./problem-files";
import { startCheck } from "./use-check";
import { useWorkspaceStore } from "./workspace-store";

const PEAKS = [1, 2, 3, 5, 10];
const EXTRA_TRAFFIC = [0, 10, 25, 50];
const SLOWER_BY = 10;

type Verdict = ReturnType<typeof provenBy>;

/**
 * Turns Sandbox designs into a problem: a design to start from and one that solves it, both taken from the
 * canvas, with a brief, targets, what learners cannot change and what the check plays. Testing runs Check
 * solution on both designs; only a problem that the start fails and the solution passes can be saved as a
 * file or added to the Problems list. The form is kept on the device, so it can be closed to edit the canvas.
 */
export function ProblemMaker({
  design,
  onLoad,
  onClose,
}: {
  /** The design on the canvas. */
  design: Design;
  /** Puts one of the problem's designs on the canvas. */
  onLoad: (design: Design) => void;
  onClose: () => void;
}) {
  const { draft, setDraft, startOver } = useOwnProblems();
  const built = problemFromDraft(draft);
  // A test counts only for the problem exactly as it was tested.
  const current = built.ok ? JSON.stringify(built.problem) : undefined;
  const [tested, setTested] = useState<{ of: string; verdict: Verdict } | undefined>();
  const [testing, setTesting] = useState(false);
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);
  useEffect(() => {
    // As in the other sheets: keys must not reach the editor behind it, and Escape closes it.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  const replacesWork = built.ok && useWorkspaceStore.getState().forgetsWork(built.problem);
  const verdict = tested && tested.of === current ? tested.verdict : undefined;
  const test = async (problem: Problem) => {
    const start = startCheck({ ...problem, phaseIndex: 0, phaseCount: 1 }, problem.startingDesign);
    const solution = startCheck({ ...problem, phaseIndex: 0, phaseCount: 1 }, problem.referenceSolutions[0]!);
    stop.current = () => {
      start.stop();
      solution.stop();
    };
    setTesting(true);
    const outcomes = await Promise.all([start.outcome, solution.outcome]);
    setTesting(false);
    setTested({ of: JSON.stringify(problem), verdict: provenBy(...outcomes) });
  };

  const take = (field: "starting" | "solution") =>
    setDraft({
      [field]: design,
      // Targets already tried on the design in the Sandbox are a good start.
      ...(draft.targets.length === 0 && design.targets ? { targets: design.targets } : {}),
    });
  const kept = draft.starting?.nodes.filter((node) => node.type !== "clients") ?? [];

  return (
    <div className="scrim">
      <section className="sheet" role="dialog" aria-modal="true" aria-labelledby="maker-title">
        <header className="sheet-head">
          <div className="sheet-meta">
            <h2 id="maker-title" className="brief-title">
              Make a problem
            </h2>
            <span className="spacer" />
            <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
              <Icon name="x" small />
            </button>
          </div>
          <p className="hint">
            Someone else, or you in a month, gets the starting design and has to meet the targets. What you
            fill in stays here when you close this to work on the canvas.
          </p>
        </header>
        <div className="sheet-body maker">
          <Part title="Designs">
            <DesignSlot
              label="Starting design"
              hint="Misses at least one target."
              design={draft.starting}
              onTake={() => take("starting")}
              onLoad={onLoad}
            />
            <DesignSlot
              label="Solution"
              hint="Meets every target. Learners never see it."
              design={draft.solution}
              onTake={() => take("solution")}
              onLoad={onLoad}
            />
          </Part>
          <Part title="Brief">
            <TextField label="Title" value={draft.title} onChange={(title) => setDraft({ title })} />
            <TextField
              label="Story"
              hint="The situation, what must be achieved, and what the check does. A blank line starts a paragraph."
              rows={5}
              value={draft.story}
              onChange={(story) => setDraft({ story })}
            />
            <TextField
              label="Hints"
              hint="One a line, from a nudge to nearly the answer."
              rows={3}
              value={draft.hints}
              onChange={(hints) => setDraft({ hints })}
            />
            <TextField
              label="After solving"
              hint="Why the solution works."
              rows={3}
              value={draft.debrief}
              onChange={(debrief) => setDraft({ debrief })}
            />
            <TextField
              label="Topics"
              hint="Separated by commas, such as caching, latency."
              value={draft.concepts}
              onChange={(concepts) => setDraft({ concepts })}
            />
            <Choice
              label="Difficulty"
              value={String(draft.difficulty)}
              onChange={(value) => setDraft({ difficulty: Number(value) })}
              options={Array.from({ length: 10 }, (_, i) => [String(i + 1), `${i + 1} of 10`])}
            />
          </Part>
          <Part title="Targets">
            <TargetFields targets={draft.targets} onChange={(targets) => setDraft({ targets })} asTyped />
          </Part>
          <Part title="What learners can change">
            <p className="hint">The users always stay as they are. Tick what else must stay.</p>
            {kept.map((node) => (
              <Tick
                key={node.id}
                label={node.id}
                checked={draft.keep.includes(node.id)}
                onChange={(on) =>
                  setDraft({
                    keep: on ? [...draft.keep, node.id] : draft.keep.filter((id) => id !== node.id),
                  })
                }
              />
            ))}
            <Tick
              label="Offer every component, not only the kinds in the two designs"
              checked={draft.anyComponent}
              onChange={(anyComponent) => setDraft({ anyComponent })}
            />
          </Part>
          <Part title="The check">
            <p className="hint">A minute of the users' traffic, three times with different random draws.</p>
            <Choice
              label="Peak for 20 seconds"
              value={String(draft.peak)}
              onChange={(value) => setDraft({ peak: Number(value) })}
              options={PEAKS.map((times) => [String(times), times === 1 ? "none" : `${times} times`])}
            />
            <Choice
              label="Play it again with more traffic"
              value={String(draft.extraTraffic)}
              onChange={(value) => setDraft({ extraTraffic: Number(value) })}
              options={EXTRA_TRAFFIC.map((extra) => [String(extra), extra === 0 ? "no" : `${extra}% more`])}
            />
            <FailureChoice draft={draft} onChange={setDraft} />
          </Part>
          {!built.ok && (
            <Part title="Still to do">
              <ul className="hint maker-missing">
                {built.missing.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </Part>
          )}
          {verdict && (
            <section
              className="maker-verdict"
              aria-live="polite"
              // At the end of a long form, so it is brought into view when it appears.
              ref={(section) => section?.scrollIntoView?.({ block: "nearest" })}
            >
              {[verdict.start, verdict.solution].map(({ ok, text }) => (
                <p key={text} className="hint">
                  <span className={ok ? "badge ok" : "badge danger"}>
                    <Icon name={ok ? "check" : "x"} small /> {ok ? "Good" : "Fix"}
                  </span>{" "}
                  {text}
                </p>
              ))}
            </section>
          )}
        </div>
        <footer className="sheet-foot">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={startOver}
            title="Empty this form for another problem; problems in the list stay"
          >
            Start over
          </button>
          <span className="spacer" />
          {verdict?.proven && built.ok ? (
            <>
              <button type="button" className="btn" onClick={() => downloadProblem(built.problem)}>
                <Icon name="download" small /> Save as a file
              </button>
              <button
                type="button"
                className="btn btn-primary"
                title={
                  replacesWork ? "Replaces the earlier version and the design you built for it" : undefined
                }
                onClick={() => {
                  onClose();
                  useWorkspaceStore.getState().openOwnProblem(built.problem);
                }}
              >
                {replacesWork ? "Replace in Problems and open" : "Add to Problems and open"}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!built.ok || testing}
              onClick={() => built.ok && void test(built.problem)}
              title="Check both designs: the start must miss a target and the solution must meet them all"
            >
              <Icon name="check" small /> {testing ? "Testing…" : "Test the problem"}
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="maker-part">
      <h3 className="caption">{title}</h3>
      {children}
    </section>
  );
}

function DesignSlot({
  label,
  hint,
  design,
  onTake,
  onLoad,
}: {
  label: string;
  hint: string;
  design: Design | undefined;
  onTake: () => void;
  onLoad: (design: Design) => void;
}) {
  return (
    <div className="maker-design">
      <span>
        <b>{label}</b>
        <span className="hint">
          {design ? design.nodes.map((node) => node.id).join(", ") || "an empty canvas" : hint}
        </span>
      </span>
      {design && (
        <button
          type="button"
          className="btn btn-ghost"
          aria-label={`Show the ${label.toLowerCase()} on the canvas`}
          onClick={() => onLoad(design)}
        >
          Show
        </button>
      )}
      <button
        type="button"
        className="btn"
        aria-label={`Use the canvas as the ${label.toLowerCase()}`}
        onClick={onTake}
      >
        {design ? "Replace with the canvas" : "Use the canvas"}
      </button>
    </div>
  );
}

function TextField({
  label,
  hint,
  rows,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  /** More than one line of text, this many shown. */
  rows?: number;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="maker-text">
      <label className="field-label" htmlFor={id}>
        {label} {hint && <small>{hint}</small>}
      </label>
      {rows ? (
        <textarea
          id={id}
          className="input"
          rows={rows}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          id={id}
          className="input"
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  /** Each option's value and text. */
  options: (readonly [string, string])[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select className="select" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function Tick({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="maker-tick">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /> {label}
    </label>
  );
}

/** What fails during the check: nothing, or a component of the starting design down or slow. */
function FailureChoice({
  draft: { starting, failure },
  onChange,
}: {
  draft: ProblemDraft;
  onChange: (changes: Partial<ProblemDraft>) => void;
}) {
  const nodes = starting ? failureChoices(starting) : [];
  // One that a new starting design no longer has stays listed, as "Still to do" asks for another.
  if (failure && !nodes.includes(failure.node)) nodes.push(failure.node);
  return (
    <Choice
      label="Failure for 10 seconds"
      value={failure ? `${failure.slowerBy ? "slow" : "down"}:${failure.node}` : ""}
      onChange={(value) => {
        const [how, node] = value.split(":");
        onChange({
          failure: node ? { node, ...(how === "slow" ? { slowerBy: SLOWER_BY } : {}) } : undefined,
        });
      }}
      options={[
        ["", "none"],
        ...nodes.flatMap((node): [string, string][] => [
          [`down:${node}`, `${node} goes down`],
          [`slow:${node}`, `${node} is ${SLOWER_BY} times slower`],
        ]),
      ]}
    />
  );
}
