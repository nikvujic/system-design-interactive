import type { LessonMetrics } from "@sdi/content";

/** What the practice run showed when a lesson step opened. */
export interface StepStart {
  metrics: LessonMetrics | undefined;
  /** Simulated time of the run when the step opened, in seconds. */
  timeSeconds: number;
}

export function stepStart(metrics: LessonMetrics | undefined): StepStart {
  return { metrics, timeSeconds: metrics?.timeSeconds ?? 0 };
}

/**
 * The metrics a step's task is judged on, so each step starts with a fresh practice run without
 * stopping the one on screen: nothing until a new metrics update arrives after the step opened, and
 * time counted from the step's start. A run that started after the step opened counts from its own
 * start at 0.
 */
export function metricsForStep(
  start: StepStart,
  metrics: LessonMetrics | undefined,
): LessonMetrics | undefined {
  if (!metrics || metrics === start.metrics) return undefined;
  const from = metrics.timeSeconds >= start.timeSeconds ? start.timeSeconds : 0;
  return { ...metrics, timeSeconds: metrics.timeSeconds - from };
}
