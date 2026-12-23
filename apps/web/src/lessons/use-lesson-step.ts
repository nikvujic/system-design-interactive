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
 * can stay as it is. Going back and forth among reached steps brings back the design each was shown with, unless the
 * learner has changed the one on the canvas, which is their work.
 */
export function sceneFor(
  { steps, startingDesign }: Walkthrough,
  target: number,
  reached: number,
  canvas: Design,
): Design | undefined {
  if (target > reached) return steps[target]?.design;
  const empty = canvas.nodes.length === 0 && canvas.annotations.length === 0;
  if (!empty && !isScene({ steps, startingDesign }, canvas)) return undefined;
  const scene =
    steps
      .slice(0, target + 1)
      .flatMap((step) => step.design ?? [])
      .at(-1) ?? startingDesign;
  return same(scene, canvas) ? undefined : scene;
}

const same = (a: Design, b: Design) => JSON.stringify(a) === JSON.stringify(b);

/** Whether the canvas holds a design just as the walkthrough showed it, without changes by the learner. */
export function isScene({ steps, startingDesign }: Omit<Walkthrough, "id">, canvas: Design): boolean {
  return [startingDesign, ...steps.flatMap((step) => step.design ?? [])].some((scene) => same(scene, canvas));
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
