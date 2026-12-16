import { LESSONS } from "@sdi/content";
import type { Design, Lesson } from "@sdi/schema";
import type { NodeKind } from "../design/design-store";
import { ComponentList, PriceNote } from "../design/Palette";
import { useWorkspaceStore } from "../problems/workspace-store";
import { Icon } from "../ui/Icon";
import { RichText } from "../ui/RichText";
import type { LessonStep } from "./use-lesson-step";

const conceptList = (lesson: Lesson) => lesson.concepts.map((c) => c.replaceAll("-", " ")).join(" · ");

/** Every lesson in order, with which ones are finished; choosing one opens it where it was left. */
export function LessonList() {
  const finished = useWorkspaceStore((state) => state.finished);
  const openLesson = useWorkspaceStore((state) => state.openLesson);
  return (
    <aside className="side side-left" aria-label="Lessons">
      <div className="panel-head">
        <h2 className="heading">Lessons</h2>
        <span className="spacer" />
        <span className="caption">
          {finished.length} of {LESSONS.length} finished
        </span>
      </div>
      <div className="side-scroll">
        <ol className="problem-list">
          {LESSONS.map((lesson, i) => {
            const done = finished.includes(lesson.id);
            return (
              <li key={lesson.id}>
                <button type="button" className="problem-item" onClick={() => openLesson(lesson.id)}>
                  <span className={done ? "problem-number done" : "problem-number"}>
                    {done ? <Icon name="check" small /> : i + 1}
                  </span>
                  <span>
                    <span className="pal-name" style={{ display: "block" }}>
                      {lesson.title}
                    </span>
                    <span className="pal-desc">{conceptList(lesson)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </aside>
  );
}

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
        <ComponentList onAdd={onAdd} allowed={lesson.unlockedComponents} />
      </div>
      <PriceNote />
    </aside>
  );
}

/**
 * The lesson tab of the right panel: the current step's explanation, its task and whether it is
 * done, the comment that follows, and moving between steps. Next waits for the task. A step that
 * comes with its own design loads it when the learner moves on to it.
 */
export function LessonGuide({ current, onLoad }: { current: LessonStep; onLoad: (design: Design) => void }) {
  const { lesson, index, step, done } = current;
  const { showStep, markFinished, openLesson, chooseLesson } = useWorkspaceStore.getState();
  const last = index === lesson.steps.length - 1;
  const nextLesson = LESSONS[LESSONS.findIndex((l) => l.id === lesson.id) + 1];

  const goTo = (target: number) => {
    // A step's own design loads the first time the learner reaches it, not when coming back to it.
    const design = lesson.steps[target]?.design;
    const reached = useWorkspaceStore.getState().lessons[lesson.id]?.done.includes(target);
    showStep(lesson.id, target);
    if (target > index && design && !reached) onLoad(design);
  };
  const finish = () => {
    markFinished(lesson.id);
    if (nextLesson) openLesson(nextLesson.id);
    else chooseLesson();
  };

  return (
    <section aria-label="Lesson step" className="lesson-guide">
      <div className="section">
        <div className="lesson-progress">
          {lesson.steps.map((s, i) => (
            <span
              key={s.title}
              aria-hidden="true"
              className={i === index ? "lesson-dot current" : i < index ? "lesson-dot past" : "lesson-dot"}
            />
          ))}
          <span className="caption">
            Step {index + 1} of {lesson.steps.length}
          </span>
        </div>
        <h2 className="brief-title">{step.title}</h2>
        {step.design && (
          <p className="hint lesson-phase">
            <Icon name="fit" small /> This step shows its own design on the canvas.
          </p>
        )}
        <RichText text={step.body} />
      </div>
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
      <div className="lesson-nav">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={index === 0}
          onClick={() => goTo(index - 1)}
        >
          Back
        </button>
        <span className="spacer" />
        {last ? (
          <button type="button" className="btn btn-primary" disabled={!done} onClick={finish}>
            {nextLesson ? "Finish · next lesson" : "Finish lesson"}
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
    </section>
  );
}

/** The current task on the canvas, so it stays in view while the right panel shows something else. */
export function TaskBanner({ current }: { current: LessonStep }) {
  const task = current.step.task;
  if (!task) return null;
  return (
    <div className={current.done ? "task-banner done" : "task-banner"} role="status">
      <span className="task-banner-mark">
        {current.done ? <Icon name="check" small /> : current.index + 1}
      </span>
      <span>
        {current.done ? "Done. Read what happened in the Lesson tab, then go on." : task.instruction}
      </span>
    </div>
  );
}
