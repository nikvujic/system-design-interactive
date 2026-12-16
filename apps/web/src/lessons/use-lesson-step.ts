import { conditionMet, type LessonMetrics } from "@sdi/content";
import type { Design, Step } from "@sdi/schema";
import { useEffect, useRef } from "react";
import { useWorkspaceStore } from "../problems/workspace-store";
import { metricsForStep, type StepStart, stepStart } from "./step-metrics";

/** Steps to take one at a time: a lesson, or a problem's guide (under the problem's id). */
export interface Walkthrough {
  id: string;
  steps: readonly Step[];
}

export interface CurrentStep {
  walkthrough: Walkthrough;
  /** The step shown, counted from 0. */
  index: number;
  step: Step;
  /** Whether the step's task is done, or the step has no task. Once done, a task stays done. */
  done: boolean;
}

/**
 * The current step of a lesson or guide that has been started, watching its task: when the task's
 * condition holds for the design and the practice run since the step opened, the step is marked
 * done in the workspace.
 */
export function useCurrentStep(
  walkthrough: Walkthrough | undefined,
  design: Design,
  metrics: LessonMetrics | undefined,
): CurrentStep | undefined {
  const progress = useWorkspaceStore((state) => (walkthrough ? state.progress[walkthrough.id] : undefined));
  const index = Math.min(progress?.step ?? 0, (walkthrough?.steps.length ?? 1) - 1);
  const step = walkthrough?.steps[index];
  const key = walkthrough ? `${walkthrough.id}:${index}` : "";

  // Where this step's view of the run starts. A new run (metrics cleared) starts it again at 0.
  const start = useRef<{ key: string; at: StepStart }>({ key, at: stepStart(metrics) });
  if (start.current.key !== key) start.current = { key, at: stepStart(metrics) };
  else if (metrics === undefined) start.current.at = stepStart(undefined);

  const recorded = progress?.done.includes(index) ?? false;
  const met =
    step?.task !== undefined &&
    !recorded &&
    conditionMet(step.task.done, design, metricsForStep(start.current.at, metrics));
  const id = walkthrough?.id;
  useEffect(() => {
    if (met && id) useWorkspaceStore.getState().markStepDone(id, index);
  }, [met, id, index]);

  if (!walkthrough || !step || !progress) return undefined;
  return { walkthrough, index, step, done: !step.task || recorded || met };
}
