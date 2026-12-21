import { LiveRun, seconds } from "@sdi/engine";
import { type Condition, type Design, parseDesign, parseDraftDesign, type Step } from "@sdi/schema";
import { expect, it } from "vitest";
import { GLOSSARY, termsIn } from "./glossary";
import { conditionMet, type LessonMetrics } from "./lessons/conditions";

/** The longest `runFor` inside a condition, so a check runs at least that long. */
function runForSeconds(condition: Condition): number {
  if (condition.kind === "runFor") return condition.seconds;
  if (condition.kind === "all") return Math.max(0, ...condition.conditions.map(runForSeconds));
  return 0;
}

/** The outages a condition asks for, which the learner starts by hand. */
function outagesAskedFor(condition: Condition): Extract<Condition, { kind: "outage" }>[] {
  if (condition.kind === "all") return condition.conditions.flatMap(outagesAskedFor);
  return condition.kind === "outage" ? [condition] : [];
}

/**
 * Runs a design the way the practice run would, and returns its design and latest metrics window. A
 * design that cannot run yet, such as one still being built, has no metrics. When the condition asks
 * for an outage, after a few seconds the nodes it names go down, or are slowed ten times; one naming none
 * takes down every external service, or crashes or slows the first server when it asks for a server.
 */
function practiceRun(draft: Design, condition: Condition): { design: Design; metrics?: LessonMetrics } {
  const parsed = parseDesign(draft);
  if (!parsed.ok) {
    const partial = parseDraftDesign(draft);
    if (!partial.ok) throw new Error(partial.errors.join("; "));
    return { design: partial.design };
  }
  const run = new LiveRun(parsed.design, { seed: 1 });
  const outages = outagesAskedFor(condition);
  if (outages.length > 0) {
    run.advance(seconds(5));
    const servers = parsed.design.nodes.filter((node) => node.type === "server");
    const down = new Set<string>();
    for (const outage of outages) {
      if (outage.slow) run.setSlowerBy(outage.node ?? servers[0]!.id, 10);
      else if (outage.node !== undefined) down.add(outage.node);
      else if (outage.type === "server") down.add(servers[0]!.id);
      else for (const node of parsed.design.nodes) if (node.type === "external_service") down.add(node.id);
    }
    for (const id of down) run.setOutage(id, true);
  }
  run.advance(seconds(Math.max(15, runForSeconds(condition) + 1)));
  return { design: parsed.design, metrics: run.metrics(5) as LessonMetrics };
}

/** Whether a condition looks at the design itself, rather than only at the run. */
function asksForChange(condition: Condition): boolean {
  if (condition.kind === "all") return condition.conditions.some(asksForChange);
  return (
    condition.kind === "node" ||
    condition.kind === "connection" ||
    condition.kind === "connectionBetween" ||
    condition.kind === "setting"
  );
}

/**
 * Content validation for guided steps, shared by lessons and problem guides; call it inside a
 * `describe`. Each step starts with a fresh practice run, so no task may hold before anything has
 * run. A task with an example asks for a change: the example completes it (keeping to `rules`, when
 * given), and running the design the learner starts the step with does not. A task without one,
 * about the run alone, asks the learner to watch: running the starting design completes it. Every
 * glossary term the text marks must exist.
 */
export function testSteps(
  startingDesign: Design,
  steps: readonly Step[],
  rules?: (design: Design) => string[],
) {
  // The design on the canvas when each step starts: the step's own design, else what the learner
  // most likely has after the step before (its task's example, when it has one).
  let canvas = startingDesign;
  const cases = steps.flatMap((step) => {
    const before = step.design ?? canvas;
    canvas = step.task?.example ?? before;
    return step.task ? [[step.title, { task: step.task, before }] as const] : [];
  });

  it.each(cases)("'%s' is not done before anything has run", (_title, { task, before }) => {
    const { design } = practiceRun(before, task.done);
    expect(conditionMet(task.done, design, undefined)).toBe(false);
  });

  it.each(cases)("'%s' can be completed from where the step starts", (_title, { task, before }) => {
    if (task.example) {
      if (rules) expect(rules(task.example), "rules").toEqual([]);
      const done = practiceRun(task.example, task.done);
      expect(conditionMet(task.done, done.design, done.metrics), "example").toBe(true);
      const start = practiceRun(before, task.done);
      expect(conditionMet(task.done, start.design, start.metrics), "starting design").toBe(false);
    } else if (asksForChange(task.done)) {
      const { design } = practiceRun(before, task.done);
      expect(conditionMet(task.done, design, undefined)).toBe(false);
    } else {
      const start = practiceRun(before, task.done);
      expect(conditionMet(task.done, start.design, start.metrics)).toBe(true);
    }
  });

  it("starts from the starting design, not a design of its own on the first step", () => {
    expect(steps[0]?.design).toBeUndefined();
  });

  it("only refers to glossary terms that exist", () => {
    const texts = steps.flatMap((step) => [
      step.body,
      ...(step.task ? [step.task.instruction, step.task.feedback] : []),
      ...(step.question
        ? [step.question.prompt, ...step.question.options.flatMap((o) => [o.text, o.explanation])]
        : []),
    ]);
    for (const text of texts)
      for (const id of termsIn(text)) expect(GLOSSARY, `[[${id}]]`).toHaveProperty(id);
  });

  it("keeps glossary terms out of answer options, which are buttons themselves", () => {
    const options = steps.flatMap((step) => step.question?.options.map((o) => o.text) ?? []);
    for (const text of options) expect(termsIn(text), text).toEqual([]);
  });
}
