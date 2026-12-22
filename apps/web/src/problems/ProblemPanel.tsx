import { LESSONS, PROBLEMS } from "@sdi/content";
import { type PhasedProblem, type Problem, phaseTitle } from "@sdi/schema";
import { useState } from "react";
import type { NodeKind } from "../design/design-store";
import { ComponentList, PriceNote } from "../design/Palette";
import { ListGroup } from "../learn/ListGroup";
import { searchLessons, searchProblems } from "../learn/lesson-search";
import { nextProblem } from "../learn/next-problem";
import { OtherMatches } from "../learn/OtherMatches";
import { Icon } from "../ui/Icon";
import { useLayoutStore } from "../ui/layout-store";
import { RichText } from "../ui/RichText";
import { HelpfulLessons } from "./HelpfulLessons";
import { checkDescription, formatLimit, TARGET_LABEL } from "./targets";
import { useWorkspaceStore } from "./workspace-store";

/** The groups of the problem list, by difficulty out of 10. */
const GROUPS = [
  { id: "problems-easier", title: "Easier · difficulty 1 to 3", from: 1, to: 3 },
  { id: "problems-medium", title: "Medium · difficulty 4 and 5", from: 4, to: 5 },
  { id: "problems-harder", title: "Harder · difficulty 6 and up", from: 6, to: 10 },
];

/**
 * Every problem, grouped by difficulty, with which ones are solved; choosing one opens it. The suggested
 * problem's group starts open and the others folded. A search lists the matching problems instead, best
 * match first, then the lessons on the same topic.
 */
export function ProblemList() {
  const solved = useWorkspaceStore((state) => state.solved);
  const finished = useWorkspaceStore((state) => state.finished);
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const shown = searchProblems(PROBLEMS, query);
  const next = nextProblem(PROBLEMS, solved, finished);
  const [currentDifficulty] = useState(next?.problem.difficulty ?? 1);
  return (
    <aside className="side side-left" aria-label="Problems">
      <div className="panel-head">
        <h2 className="heading">Foundations</h2>
        <span className="spacer" />
        <span className="caption">
          {solved.length} of {PROBLEMS.length} solved
        </span>
      </div>
      <div className="lesson-search">
        <input
          className="input"
          type="search"
          placeholder="Search problems, such as “queue”"
          aria-label="Search problems"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="side-scroll">
        {next && !searching && (
          <button
            type="button"
            className="btn lesson-continue"
            title={
              next.prepared ? "You finished the lessons that help with it" : "The easiest one not solved yet"
            }
            onClick={() => useWorkspaceStore.getState().openProblem(next.problem.id)}
          >
            <Icon name="play" small />
            <span>
              Try next: {PROBLEMS.indexOf(next.problem) + 1}. {next.problem.title}
            </span>
          </button>
        )}
        {shown.length === 0 && <p className="hint lesson-search-empty">No problem matches “{query}”.</p>}
        {searching ? (
          <>
            <ol className="problem-list">
              {shown.map(({ item }) => (
                <ProblemRow key={item.id} problem={item} />
              ))}
            </ol>
            <OtherMatches
              heading="Lessons that match"
              icon="book"
              matches={searchLessons(LESSONS, query)}
              onOpen={useWorkspaceStore.getState().openLesson}
            />
          </>
        ) : (
          GROUPS.map(({ id, title, from, to }) => {
            const problems = PROBLEMS.filter(({ difficulty }) => difficulty >= from && difficulty <= to);
            return (
              <ListGroup
                key={id}
                id={id}
                title={title}
                done={problems.filter((problem) => solved.includes(problem.id)).length}
                of={problems.length}
                startsOpen={currentDifficulty >= from && currentDifficulty <= to}
              >
                {problems.map((problem) => (
                  <ProblemRow key={problem.id} problem={problem} />
                ))}
              </ListGroup>
            );
          })
        )}
      </div>
    </aside>
  );
}

function ProblemRow({ problem }: { problem: Problem }) {
  const done = useWorkspaceStore((state) => state.solved.includes(problem.id));
  const phase = useWorkspaceStore((state) => state.phases[problem.id] ?? 0);
  return (
    <li>
      <button
        type="button"
        className="problem-item"
        onClick={() => useWorkspaceStore.getState().openProblem(problem.id)}
      >
        <span className={done ? "problem-number done" : "problem-number"}>
          {done ? <Icon name="check" small /> : PROBLEMS.indexOf(problem) + 1}
        </span>
        <span>
          <span className="pal-name" style={{ display: "block" }}>
            {problem.title}
          </span>
          <span className="pal-desc">
            Difficulty {problem.difficulty} of 10 ·{" "}
            {problem.phases.length > 0 &&
              `${problem.phases.length + 1} phases${phase > 0 ? `, on phase ${phase + 1}` : ""} · `}
            {problem.concepts.map((c) => c.replaceAll("-", " ")).join(" · ")}
          </span>
        </span>
      </button>
    </li>
  );
}

/**
 * The left panel while solving a problem. The Brief tab holds the story, the targets, what Check
 * solution runs, hints shown one at a time, and the concepts; the Components tab lists what the
 * problem lets you add.
 */
export function ProblemPanel({
  problem,
  onAdd,
}: {
  problem: PhasedProblem;
  onAdd: (kind: NodeKind) => void;
}) {
  const [tab, setTab] = useState<"brief" | "components">("brief");
  // Kept here, so hints stay shown after a look at the Components tab.
  const [hintsShown, setHintsShown] = useState(0);
  const chooseProblem = useWorkspaceStore((state) => state.chooseProblem);
  return (
    <aside className="side side-left" aria-label="Problem">
      <div className="tabs">
        <div role="tablist" aria-label="Problem" style={{ display: "flex", gap: 2 }}>
          <button
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === "brief"}
            onClick={() => setTab("brief")}
          >
            Brief
          </button>
          <button
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === "components"}
            onClick={() => setTab("components")}
          >
            Components <span className="faint">{problem.unlockedComponents.length}</span>
          </button>
        </div>
      </div>
      <div className="side-scroll" role="tabpanel" aria-label={tab === "brief" ? "Brief" : "Components"}>
        {tab === "brief" ? (
          <Brief
            problem={problem}
            hintsShown={hintsShown}
            onHint={() => setHintsShown(hintsShown + 1)}
            onAllProblems={chooseProblem}
            onGuide={() => {
              setTab("components");
              useLayoutStore.getState().setRightCollapsed(false);
            }}
          />
        ) : (
          <ComponentList onAdd={onAdd} allowed={problem.unlockedComponents} />
        )}
      </div>
      {tab === "components" && <PriceNote />}
    </aside>
  );
}

function Brief({
  problem,
  hintsShown,
  onHint,
  onAllProblems,
  onGuide,
}: {
  problem: PhasedProblem;
  hintsShown: number;
  /** Shows one more hint. */
  onHint: () => void;
  onAllProblems: () => void;
  /** Called when the guide opens, whose steps ask for components. */
  onGuide: () => void;
}) {
  const number = PROBLEMS.findIndex((p) => p.id === problem.id) + 1;
  return (
    <>
      <div className="section">
        <button type="button" className="link-button caption" onClick={onAllProblems}>
          Foundations · {number} of {PROBLEMS.length} · all problems
        </button>
        <h2 className="brief-title">{problem.title}</h2>
        {problem.phaseCount > 1 && (
          <p className="caption phase-label">
            Phase {problem.phaseIndex + 1} of {problem.phaseCount} · {phaseTitle(problem, problem.phaseIndex)}
            {problem.phaseIndex > 0 && (
              <>
                {" · "}
                <button
                  type="button"
                  className="link-button caption"
                  onClick={() => useWorkspaceStore.getState().restartProblem(problem.id)}
                  title="Go back to the first phase and its starting design"
                >
                  Start over from phase 1
                </button>
              </>
            )}
          </p>
        )}
        <RichText text={problem.story} />
      </div>
      <div className="section">
        <span className="caption">Targets · measured at the clients, after the warm-up</span>
        {problem.targets.map((target) => (
          <div key={target.metric} className="cost-row">
            <span>{TARGET_LABEL[target.metric]}</span>
            <b>{formatLimit(target)}</b>
          </div>
        ))}
      </div>
      <div className="section">
        <span className="caption">What the check runs</span>
        <p className="hint">{checkDescription(problem)}</p>
      </div>
      <div className="section" style={{ borderBottom: 0 }}>
        {problem.guide.length > 0 && <GuideButton problemId={problem.id} onOpen={onGuide} />}
        {problem.hints.slice(0, hintsShown).map((hint, i) => (
          <p key={hint} className="brief-hint">
            <Icon name="hint" small />{" "}
            <span>
              <b>Hint {i + 1}.</b> <RichText text={hint} inline />
            </span>
          </p>
        ))}
        {hintsShown < problem.hints.length && (
          <button type="button" className="link-button learn" onClick={onHint}>
            <Icon name="hint" small />
            Show hint {hintsShown + 1} of {problem.hints.length}
          </button>
        )}
        <p className="hint" style={{ marginTop: 8 }}>
          Concepts: {problem.concepts.map((c) => c.replaceAll("-", " ")).join(", ")}
        </p>
        <HelpfulLessons ids={problem.lessons} />
      </div>
    </>
  );
}

/**
 * Opens the problem's guide in the right panel: a walk through one solution that explains each change.
 * It is offered after the hints, for a learner who would rather be taught than keep guessing.
 */
function GuideButton({ problemId, onOpen }: { problemId: string; onOpen: () => void }) {
  const started = useWorkspaceStore((state) => state.progress[problemId] !== undefined);
  if (started) return <p className="hint">The guide is open in the right panel.</p>;
  return (
    <button
      type="button"
      className="btn lesson-start"
      onClick={() => {
        useWorkspaceStore.getState().showStep(problemId, 0);
        onOpen();
      }}
      title="Walk through one way to solve this problem, step by step"
    >
      <Icon name="book" small />
      Walk me through it
    </button>
  );
}
