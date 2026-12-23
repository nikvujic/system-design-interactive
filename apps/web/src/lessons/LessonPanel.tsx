import { LESSON_LEVELS, LESSONS, PROBLEMS } from "@sdi/content";
import type { Design, Lesson, Widget } from "@sdi/schema";
import { useEffect, useState } from "react";
import { type NodeKind, useDesignStore } from "../design/design-store";
import { ComponentList, PriceNote } from "../design/Palette";
import { conceptList } from "../learn/concept-name";
import { ListGroup } from "../learn/ListGroup";
import { searchLessons, searchProblems } from "../learn/lesson-search";
import { nextLesson } from "../learn/next-lesson";
import { OtherMatches } from "../learn/OtherMatches";
import { useWorkspaceStore } from "../problems/workspace-store";
import { Icon } from "../ui/Icon";
import { RichText } from "../ui/RichText";
import { StepWidget } from "../widgets/Widget";
import { FigureChart } from "./FigureChart";
import { QuestionCard } from "./QuestionCard";
import { type CurrentStep, drawingOf, isEmpty, same, sceneFor } from "./use-lesson-step";

/** The levels that have lessons, in order. */
const LEVELS = [...new Set(LESSONS.map((lesson) => lesson.level))];

/**
 * Every lesson in order, grouped by level, with which ones are finished and how far a started one
 * got; choosing one opens it where it was left. The level the learner is on starts open and the others
 * folded. A search lists the matching lessons instead, best match first, then the problems on the same topic.
 */
export function LessonList() {
  const finished = useWorkspaceStore((state) => state.finished);
  const progress = useWorkspaceStore((state) => state.progress);
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const shown = searchLessons(LESSONS, query);
  const lastLesson = useWorkspaceStore((state) => state.lastLesson);
  const next = nextLesson(LESSONS, finished, progress, lastLesson);
  const [currentLevel] = useState((next ?? LESSONS[0])?.level);
  return (
    <aside className="side side-left" aria-label="Lessons">
      <div className="panel-head">
        <h2 className="heading">Lessons</h2>
        <span className="spacer" />
        <span className="caption">
          {finished.length} of {LESSONS.length} finished
        </span>
      </div>
      <div className="lesson-search">
        <input
          className="input"
          type="search"
          placeholder="Search lessons, such as “quorum”"
          aria-label="Search lessons"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="side-scroll">
        {next && !searching && (
          <button
            type="button"
            className="btn lesson-continue"
            onClick={() => useWorkspaceStore.getState().openLesson(next.id)}
          >
            <Icon name="play" small />
            <span>
              Continue with {LESSONS.indexOf(next) + 1}. {next.title}
            </span>
          </button>
        )}
        {shown.length === 0 && <p className="hint lesson-search-empty">No lesson matches “{query}”.</p>}
        {searching ? (
          <>
            <ol className="problem-list">
              {shown.map(({ item, step }) => (
                <LessonRow key={item.id} lesson={item} foundInStep={step} />
              ))}
            </ol>
            <OtherMatches
              heading="Problems that match"
              icon="play"
              matches={searchProblems(PROBLEMS, query)}
              onOpen={useWorkspaceStore.getState().openProblem}
            />
          </>
        ) : (
          LEVELS.map((level) => {
            const lessons = LESSONS.filter((lesson) => lesson.level === level);
            return (
              <ListGroup
                key={level}
                id={`lessons-level-${level}`}
                title={`Level ${level} · ${LESSON_LEVELS[level]}`}
                done={lessons.filter((lesson) => finished.includes(lesson.id)).length}
                of={lessons.length}
                startsOpen={level === currentLevel}
              >
                {lessons.map((lesson) => (
                  <LessonRow key={lesson.id} lesson={lesson} />
                ))}
              </ListGroup>
            );
          })
        )}
      </div>
    </aside>
  );
}

/** One lesson in the list. Its number marks it finished, or not, by hand; the rest opens it. */
function LessonRow({ lesson, foundInStep }: { lesson: Lesson; foundInStep?: string }) {
  const done = useWorkspaceStore((state) => state.finished.includes(lesson.id));
  const started = useWorkspaceStore((state) => state.progress[lesson.id]);
  const { openLesson, toggleFinished } = useWorkspaceStore.getState();
  const number = LESSONS.indexOf(lesson) + 1;
  return (
    <li className="lesson-row">
      <button
        type="button"
        className={done ? "problem-number done" : "problem-number"}
        aria-pressed={done}
        aria-label={`Lesson ${number} finished`}
        title={done ? "Finished; click to mark it not finished" : "Click to mark it finished"}
        onClick={() => toggleFinished(lesson.id)}
      >
        {done ? <Icon name="check" small /> : number}
      </button>
      <button type="button" className="problem-item" onClick={() => openLesson(lesson.id)}>
        <span className="pal-name" style={{ display: "block" }}>
          {lesson.title}
        </span>
        <span className="pal-desc">
          {!done && started && started.step > 0
            ? `Step ${started.step + 1} of ${lesson.steps.length} · `
            : ""}
          {foundInStep ? `Mentioned in the step “${foundInStep}”` : conceptList(lesson.concepts)}
        </span>
      </button>
    </li>
  );
}

/** Whether a lesson has anything to run or build, rather than questions, drawings and diagrams alone. */
const runsDesigns = (lesson: Lesson) =>
  lesson.unlockedComponents?.length !== 0 ||
  lesson.startingDesign.nodes.length > 0 ||
  lesson.steps.some((step) => (step.design?.nodes.length ?? 0) > 0);

/** The left panel during a lesson: where it sits among the lessons, and the components it uses. */
export function LessonSidebar({ lesson, onAdd }: { lesson: Lesson; onAdd: (kind: NodeKind) => void }) {
  const { chooseLesson, restartLesson } = useWorkspaceStore.getState();
  const number = LESSONS.findIndex((l) => l.id === lesson.id) + 1;
  return (
    <aside className="side side-left" aria-label="Lesson">
      <div className="section">
        <button type="button" className="link-button caption" onClick={chooseLesson}>
          Lesson {number} of {LESSONS.length} · all lessons
        </button>
        <h2 className="brief-title">{lesson.title}</h2>
        <p className="brief-text">{lesson.summary}</p>
        <button
          type="button"
          className="link-button caption"
          onClick={() => restartLesson(lesson.id)}
          title="Go back to the first step and the lesson's starting design"
        >
          <Icon name="reset" small /> Start over
        </button>
      </div>
      <div className="side-scroll">
        {!runsDesigns(lesson) && (
          <p className="hint lesson-no-canvas">
            Nothing to build in this lesson: the canvas shows drawings and diagrams, and the questions are in
            the panel on the right. Notes and boundaries can be added around them.
          </p>
        )}
        <ComponentList onAdd={onAdd} allowed={lesson.unlockedComponents} />
      </div>
      <PriceNote />
    </aside>
  );
}

/** Marks a lesson finished and opens the next one, or the lesson list after the last. */
export function lessonFinish(lesson: Lesson): { label: string; action: () => void } {
  const next = LESSONS[LESSONS.findIndex((l) => l.id === lesson.id) + 1];
  return {
    label: next ? "Next lesson" : "Finish lesson",
    action: () => {
      const { markFinished, openLesson, chooseLesson } = useWorkspaceStore.getState();
      markFinished(lesson.id);
      if (next) openLesson(next.id);
      else chooseLesson();
    },
  };
}

/**
 * The right panel's tab for a lesson or a problem's guide: the current step's explanation, its task
 * and whether it is done, the comment that follows, and moving between steps. Next waits for the
 * task, and the last step ends with `finish`. A step that comes with its own design shows it (see `sceneFor`).
 */
/**
 * A lesson step's diagram shown large on the canvas. It can be hidden to reach notes underneath; each
 * step starts with it shown and with the diagram's own settings fresh, as the step's text expects.
 */
export function StageDiagram({ title, widget }: { title: string; widget: Widget }) {
  const [hidden, setHidden] = useState(false);
  // Hidden rather than removed, so the diagram keeps what the learner set when it is shown again.
  return (
    <>
      {hidden && (
        <button type="button" className="btn canvas-stage-show" onClick={() => setHidden(false)}>
          <Icon name="fit" small /> Show the diagram
        </button>
      )}
      <section className="canvas-stage" aria-label="Diagram for this step" hidden={hidden}>
        <div className="canvas-stage-head">
          <h2 className="brief-title">{title}</h2>
          <button type="button" className="link-button caption" onClick={() => setHidden(true)}>
            Hide
          </button>
        </div>
        <StepWidget widget={widget} />
      </section>
    </>
  );
}

export function StepGuide({
  current,
  onLoad,
  finish,
  onClose,
  widgetOnCanvas = false,
}: {
  current: CurrentStep;
  /** `scene` is set when a step brings its own design, a new situation that starts without earlier outages. */
  onLoad: (design: Design, scene?: boolean) => void;
  finish: { label: string; action: () => void };
  /** Shown as a way to leave the walkthrough, for guides. */
  onClose?: () => void;
  /** The step's diagram is shown on the canvas instead, so only a pointer to it appears here. */
  widgetOnCanvas?: boolean;
}) {
  const { walkthrough, index, step, done } = current;
  const last = index === walkthrough.steps.length - 1;

  const drawing = drawingOf(walkthrough, index);
  const drawingShown = useDesignStore(({ design }) => drawing !== undefined && same(drawing, design));
  // A canvas left empty at this step, such as before the step had a drawing, gets it when the lesson is opened.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only on opening, so a canvas cleared later stays clear
  useEffect(() => {
    if (drawing && isEmpty(useDesignStore.getState().design)) onLoad(drawing, true);
  }, [walkthrough.id]);

  const goTo = (target: number) => {
    const reached = useWorkspaceStore.getState().progress[walkthrough.id]?.reached ?? 0;
    const scene = sceneFor(walkthrough, target, reached, useDesignStore.getState().design);
    useWorkspaceStore.getState().showStep(walkthrough.id, target);
    if (scene) onLoad(scene, true);
  };

  return (
    <section aria-label="Lesson step" className="lesson-guide">
      <div className="lesson-nav">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={index === 0}
          onClick={() => goTo(index - 1)}
        >
          Back
        </button>
        <span className="lesson-progress">
          {walkthrough.steps.map((s, i) => (
            <span
              key={s.title}
              aria-hidden="true"
              className={i === index ? "lesson-dot current" : i < index ? "lesson-dot past" : "lesson-dot"}
            />
          ))}
          <span className="caption">
            Step {index + 1} of {walkthrough.steps.length}
          </span>
        </span>
        {last ? (
          <button type="button" className="btn btn-primary" disabled={!done} onClick={finish.action}>
            {finish.label}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            disabled={!done}
            onClick={() => goTo(index + 1)}
            title={done ? undefined : "Complete the task first"}
          >
            Next
          </button>
        )}
      </div>
      <div className="section">
        {onClose && (
          <button type="button" className="link-button caption lesson-close" onClick={onClose}>
            Close guide
          </button>
        )}
        <h2 className="brief-title">{step.title}</h2>
        {drawing ? (
          <p className="hint lesson-phase">
            <Icon name="fit" small />{" "}
            {drawingShown ? (
              "The drawing on the canvas goes with this step."
            ) : (
              <button
                type="button"
                className="link-button"
                onClick={() => onLoad(drawing, true)}
                title="Replace what is on the canvas (can be undone)"
              >
                Show this step's drawing
              </button>
            )}
          </p>
        ) : (
          step.design && (
            <p className="hint lesson-phase">
              <Icon name="fit" small /> This step shows its own design on the canvas.
            </p>
          )
        )}
        <RichText text={step.body} />
        {step.figure && <FigureChart figure={step.figure} />}
        {step.widget &&
          (widgetOnCanvas ? (
            <p className="hint lesson-phase">
              <Icon name="fit" small /> The diagram for this step is on the canvas.
            </p>
          ) : (
            <StepWidget key={`${walkthrough.id}:${index}`} widget={step.widget} />
          ))}
      </div>
      {step.question && (
        <div className="section">
          <QuestionCard
            key={`${walkthrough.id}:${index}`}
            question={step.question}
            done={done}
            onCorrect={() => useWorkspaceStore.getState().markStepDone(walkthrough.id, index)}
          />
        </div>
      )}
      {step.task && (
        <div className="section">
          <div className={done ? "lesson-task done" : "lesson-task"}>
            <span className="caption">
              {done ? (
                <>
                  <Icon name="check" small /> Done
                </>
              ) : (
                "Your turn"
              )}
            </span>
            <RichText text={step.task.instruction} className="brief-text" />
            {!done && step.task.example && (
              <button
                type="button"
                className="link-button learn"
                onClick={() => step.task?.example && onLoad(step.task.example)}
                title="Put a design that completes this task on the canvas (can be undone)"
              >
                <Icon name="hint" small /> Show me
              </button>
            )}
          </div>
          {done && (
            <div className="brief-hint lesson-feedback" role="status">
              <Icon name="book" small />
              <div>
                <RichText text={step.task.feedback} className="brief-text" />
              </div>
            </div>
          )}
        </div>
      )}
      {last && done && <PracticeProblems lessonId={walkthrough.id} />}
    </section>
  );
}

/** Problems that practise what a lesson taught, offered at its end; opening one finishes the lesson. */
function PracticeProblems({ lessonId }: { lessonId: string }) {
  const solved = useWorkspaceStore((state) => state.solved);
  const problems = PROBLEMS.filter((problem) => problem.lessons.includes(lessonId));
  if (problems.length === 0) return null;
  return (
    <div className="section related">
      <span className="caption">Try it yourself</span>
      {problems.map((problem) => (
        <button
          key={problem.id}
          type="button"
          className="link-button learn"
          onClick={() => {
            const { markFinished, openProblem } = useWorkspaceStore.getState();
            markFinished(lessonId);
            openProblem(problem.id);
          }}
        >
          <Icon name={solved.includes(problem.id) ? "check" : "play"} small /> {problem.title}
          <span className="faint">· difficulty {problem.difficulty}</span>
        </button>
      ))}
    </div>
  );
}

/** The current task on the canvas, so it stays in view while the right panel shows something else. */
export function TaskBanner({ current, tab }: { current: CurrentStep; tab: string }) {
  const { task, question } = current.step;
  if (!task && !question) return null;
  return (
    <div className={current.done ? "task-banner done" : "task-banner"} role="status">
      <span className="task-banner-mark">
        {current.done ? <Icon name="check" small /> : current.index + 1}
      </span>
      <span>
        {current.done ? (
          `Done. Read what happened in the ${tab} tab, then go on.`
        ) : task ? (
          <RichText text={task.instruction} inline />
        ) : (
          `Answer the question in the ${tab} tab.`
        )}
      </span>
    </div>
  );
}
