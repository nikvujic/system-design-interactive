import { LiveRun, seconds } from "@sdi/engine";
import { parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { clients, edge, server } from "../problems/parts";
import { testSteps } from "../steps.testing";
import { LATENCY_CURVE_RATES } from "./foundations";
import { LESSONS } from "./index";

describe.each(LESSONS.map((lesson) => [lesson.id, lesson] as const))("%s", (_id, lesson) => {
  testSteps(lesson.startingDesign, lesson.steps);
});

describe("LESSONS", () => {
  it("gives every lesson its own id", () => {
    const ids = LESSONS.map((lesson) => lesson.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("shows a latency chart that matches the simulator", () => {
    const figure = LESSONS.flatMap((lesson) => lesson.steps).find((step) =>
      step.figure?.title.startsWith("Slowest requests"),
    )?.figure;
    expect(figure?.points).toHaveLength(LATENCY_CURVE_RATES.length);
    const median = (values: number[]) => [...values].sort((a, b) => a - b)[1] ?? Number.NaN;
    LATENCY_CURVE_RATES.forEach((rate, i) => {
      const parsed = parseDesign({
        schemaVersion: 2,
        nodes: [clients(rate), server("api", 4)],
        edges: [edge("users", "api")],
      });
      if (!parsed.ok) throw new Error(parsed.errors.join("; "));
      const runs = [1, 2, 3].map((seed) => {
        const run = new LiveRun(parsed.design, { seed });
        run.advance(seconds(40));
        const metrics = run.metrics(10);
        return {
          utilization: (metrics.nodes.find((node) => node.id === "api")?.utilization ?? 0) * 100,
          p99: metrics.latency?.p99Ms ?? Number.NaN,
        };
      });
      const point = figure?.points[i];
      expect(point?.x).toBeCloseTo(median(runs.map((r) => r.utilization)), -0.5);
      expect(Math.abs((point?.y ?? 0) / median(runs.map((r) => r.p99)) - 1)).toBeLessThan(0.05);
    });
  });
});
