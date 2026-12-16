import { LiveRun, seconds } from "@sdi/engine";
import { type Condition, type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { GLOSSARY, termsIn } from "../glossary";
import { conditionMet, type LessonMetrics } from "./conditions";
import { LESSONS } from "./index";

/** The longest `runFor` inside a condition, so a check runs at least that long. */
function runForSeconds(condition: Condition): number {
  if (condition.kind === "runFor") return condition.seconds;
  if (condition.kind === "all") return Math.max(0, ...condition.conditions.map(runForSeconds));
  return 0;
}

/** Runs a design the way the practice run would, and returns its design and latest metrics window. */
function practiceRun(draft: Design, condition: Condition) {
  const parsed = parseDesign(draft);
  if (!parsed.ok) throw new Error(parsed.errors.join("; "));
  const run = new LiveRun(parsed.design, { seed: 1 });
  run.advance(seconds(Math.max(15, runForSeconds(condition) + 1)));
  return { design: parsed.design, metrics: run.metrics(5) as LessonMetrics };
}

/** Whether a condition looks at the design itself, rather than only at the run. */
function asksForChange(condition: Condition): boolean {
  if (condition.kind === "all") return condition.conditions.some(asksForChange);
  return condition.kind === "node" || condition.kind === "connection" || condition.kind === "setting";
}

/**
 * Content validation. Each step starts with a fresh practice run, so no task may hold before
 * anything has run. A task with an example asks for a change: the example completes it, and running
 * the design the learner starts the step with does not. A task without one, about the run alone,
 * asks the learner to watch: running the starting design completes it.
 */
describe.each(LESSONS.map((lesson) => [lesson.id, lesson] as const))("%s", (_id, lesson) => {
  // The design on the canvas when each step starts: the step's own design, else what the learner
  // most likely has after the step before (its task's example, when it has one).
  let canvas: Design = lesson.startingDesign;
  const cases = lesson.steps.flatMap((step) => {
    const before = step.design ?? canvas;
    canvas = step.task?.example ?? before;
    return step.task ? [[step.title, { task: step.task, before }] as const] : [];
  });

  it.each(cases)("'%s' is not done before anything has run", (_title, { task, before }) => {
    const parsed = parseDesign(before);
    if (parsed.ok) expect(conditionMet(task.done, parsed.design, undefined)).toBe(false);
  });

  it.each(cases)("'%s' can be completed from where the step starts", (_title, { task, before }) => {
    if (task.example) {
      const done = practiceRun(task.example, task.done);
      expect(conditionMet(task.done, done.design, done.metrics), "example").toBe(true);
      const start = practiceRun(before, task.done);
      expect(conditionMet(task.done, start.design, start.metrics), "starting design").toBe(false);
    } else if (asksForChange(task.done)) {
      const parsed = parseDesign(before);
      if (parsed.ok) expect(conditionMet(task.done, parsed.design, undefined)).toBe(false);
    } else {
      const start = practiceRun(before, task.done);
      expect(conditionMet(task.done, start.design, start.metrics)).toBe(true);
    }
  });
});

describe("LESSONS", () => {
  it("only refers to glossary terms that exist", () => {
    for (const lesson of LESSONS) {
      const texts = lesson.steps.flatMap((step) => [
        step.body,
        ...(step.task ? [step.task.instruction, step.task.feedback] : []),
      ]);
      for (const text of texts)
        for (const id of termsIn(text)) expect(GLOSSARY, `${lesson.id}: [[${id}]]`).toHaveProperty(id);
    }
  });

  it("gives every lesson its own id", () => {
    const ids = LESSONS.map((lesson) => lesson.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
