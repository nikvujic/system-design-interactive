import type { LessonMetrics } from "@sdi/content";
import { describe, expect, it } from "vitest";
import { metricsForStep, stepStart } from "./step-metrics";

const at = (timeSeconds: number): LessonMetrics => ({
  timeSeconds,
  errorRate: 0,
  requests: { completed: 100, rejected: 0 },
  throughputPerSecond: 100,
  nodes: [],
});

describe("metricsForStep", () => {
  it("shows nothing until the run reports after the step opened", () => {
    const shown = at(12);
    const start = stepStart(shown);
    expect(metricsForStep(start, shown)).toBeUndefined();
    expect(metricsForStep(stepStart(undefined), undefined)).toBeUndefined();
  });

  it("counts time from when the step opened", () => {
    const start = stepStart(at(12));
    expect(metricsForStep(start, at(15))?.timeSeconds).toBe(3);
  });

  it("counts a run that started after the step opened from its own start", () => {
    const start = stepStart(at(12));
    expect(metricsForStep(start, at(2))?.timeSeconds).toBe(2);
  });

  it("counts from 0 when nothing had run when the step opened", () => {
    expect(metricsForStep(stepStart(undefined), at(4))?.timeSeconds).toBe(4);
  });
});
