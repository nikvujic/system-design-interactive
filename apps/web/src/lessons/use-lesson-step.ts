import { conditionMet, type LessonMetrics } from "@sdi/content";
import type { Design, Lesson, Step } from "@sdi/schema";
import { useEffect, useRef } from "react";
import { useWorkspaceStore } from "../problems/workspace-store";
import { metricsForStep, type StepStart, stepStart } from "./step-metrics";

export interface LessonStep {
  lesson: Lesson;
  /** The step shown, counted from 0. */
  index: number;
  step: Step;
  /** Whether the step's task is done, or the step has no task. Once done, a task stays done. */
  done: boolean;
}

/**
 * The open lesson's current step, watching its task: when the task's condition holds for the design
 * and the practice run since the step opened, the step is marked done in the workspace.
 */
export function useLessonStep(
  lesson: Lesson | undefined,
  design: Design,
  metrics: LessonMetrics | undefined,
): LessonStep | undefined {
  const progress = useWorkspaceStore((state) => (lesson ? state.lessons[lesson.id] : undefined));
  const index = Math.min(progress?.step ?? 0, (lesson?.steps.length ?? 1) - 1);
  const step = lesson?.steps[index];
  const key = lesson ? `${lesson.id}:${index}` : "";

  // Where this step's view of the run starts. A new run (metrics cleared) starts it again at 0.
  const start = useRef<{ key: string; at: StepStart }>({ key, at: stepStart(metrics) });
  if (start.current.key !== key) start.current = { key, at: stepStart(metrics) };
  else if (metrics === undefined) start.current.at = stepStart(undefined);

  const recorded = progress?.done.includes(index) ?? false;
  const met =
    step?.task !== undefined &&
    !recorded &&
    conditionMet(step.task.done, design, metricsForStep(start.current.at, metrics));
  useEffect(() => {
    if (met && lesson) useWorkspaceStore.getState().markStepDone(lesson.id, index);
  }, [met, lesson, index]);

  if (!lesson || !step) return undefined;
  return { lesson, index, step, done: !step.task || recorded || met };
}
