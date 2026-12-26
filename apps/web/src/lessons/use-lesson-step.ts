import { conditionMet, type LessonMetrics } from "@sdi/content";
import type { Design, Step } from "@sdi/schema";
import { useEffect, useRef } from "react";
import { type StepProgress, useWorkspaceStore } from "../problems/workspace-store";
import { metricsForStep, type StepStart, stepStart } from "./step-metrics";

/** Steps to take one at a time: a lesson, or a problem's guide (under the problem's id). */
export interface Walkthrough {
  id: string;
  steps: readonly Step[];
  startingDesign: Design;
}

export interface CurrentStep {
  walkthrough: Walkthrough;
  /** The step shown, counted from 0. */
  index: number;
  step: Step;
  /** Whether the step's task or question is done, or it has neither. Once done, it stays done. */
  done: boolean;
  /** Whether the task has just been completed and is not yet recorded as done. */
  justDone: boolean;
}

/**
 * The step a walkthrough is at, and whether its task is done: recorded earlier, or completed now by
 * the design and the run since the step opened (`metrics`). A walkthrough that has not been started
 * (no progress) has no current step, so nothing about it can be completed.
 */
export function currentStep(
  walkthrough: Walkthrough,
  progress: StepProgress | undefined,
  design: Design,
  metrics: LessonMetrics | undefined,
): CurrentStep | undefined {
  if (!progress) return undefined;
  const index = Math.min(progress.step, walkthrough.steps.length - 1);
  const step = walkthrough.steps[index];
  if (!step) return undefined;
  const recorded = progress.done.includes(index);
  const justDone = !recorded && step.task !== undefined && conditionMet(step.task.done, design, metrics);
  const asks = step.task !== undefined || step.question !== undefined;
  return { walkthrough, index, step, done: !asks || recorded || justDone, justDone };
}

/**
 * What going to a step puts on the canvas: its own design the first time it is reached, and nothing when the canvas
 * can stay as it is. Going back and forth among reached steps brings back what each is about, with the tasks up to
 * there solved, unless the learner has changed the design on the canvas, which is their work.
 */
export function sceneFor(
  walkthrough: Walkthrough,
  target: number,
  { reached, done }: Pick<StepProgress, "reached" | "done">,
  canvas: Design,
): Design | undefined {
  const { steps, startingDesign } = walkthrough;
  if (target > reached) return steps[target]?.design;
  if (!isEmpty(canvas) && !isScene(walkthrough, canvas)) return undefined;
  let scene = startingDesign;
  steps.slice(0, target + 1).forEach((step, i) => {
    scene = step.design ?? scene;
    if (done.includes(i)) scene = step.task?.example ?? scene;
  });
  return same(scene, canvas) ? undefined : scene;
}

/** The picture a step comes with, which only explains it and has nothing to run. */
export function drawingOf({ steps, startingDesign }: Walkthrough, index: number): Design | undefined {
  const own = steps[index]?.design ?? (index === 0 ? startingDesign : undefined);
  return own && own.nodes.length === 0 && !isEmpty(own) ? own : undefined;
}

export const isEmpty = (design: Design) => design.nodes.length === 0 && design.annotations.length === 0;

export const same = (a: Design, b: Design) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Whether the canvas holds a design just as the walkthrough showed it, without changes by the learner. */
export function isScene({ steps, startingDesign }: Walkthrough, canvas: Design): boolean {
  return (
    same(startingDesign, canvas) ||
    steps.some(
      ({ design, task }) =>
        (design && same(design, canvas)) || (task?.example !== undefined && same(task.example, canvas)),
    )
  );
}

/**
 * The current step of a lesson or guide that has been started, watching its task: once the task is
 * completed, the step is recorded as done in the workspace.
 */
export function useCurrentStep(
  walkthrough: Walkthrough | undefined,
  design: Design,
  metrics: LessonMetrics | undefined,
): CurrentStep | undefined {
  const progress = useWorkspaceStore((state) => (walkthrough ? state.progress[walkthrough.id] : undefined));
  const key = walkthrough && progress ? `${walkthrough.id}:${progress.step}` : "";

  // Where this step's view of the run starts. A new run (metrics cleared) starts it again at 0.
  const start = useRef<{ key: string; at: StepStart }>({ key, at: stepStart(metrics) });
  if (start.current.key !== key) start.current = { key, at: stepStart(metrics) };
  else if (metrics === undefined) start.current.at = stepStart(undefined);

  const current = walkthrough
    ? currentStep(walkthrough, progress, design, metricsForStep(start.current.at, metrics))
    : undefined;
  const completedId = current?.justDone ? current.walkthrough.id : undefined;
  const completedIndex = current?.index ?? 0;
  useEffect(() => {
    if (completedId) useWorkspaceStore.getState().markStepDone(completedId, completedIndex);
  }, [completedId, completedIndex]);
  return current;
}
