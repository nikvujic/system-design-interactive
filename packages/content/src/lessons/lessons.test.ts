import { LiveRun, seconds } from "@sdi/engine";
import { type Design, type Figure, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { clients, edge, server } from "../problems/parts";
import { testSteps } from "../steps.testing";
import { CACHE_CURVE_SIZES, LATENCY_CURVE_RATES } from "./foundations";
import { LESSON_LEVELS, LESSONS } from "./index";

describe.each(LESSONS.map((lesson) => [lesson.id, lesson] as const))("%s", (_id, lesson) => {
  testSteps(lesson.startingDesign, lesson.steps);
});

/** The chart whose title starts with these words, from any lesson step. */
function figureTitled(start: string): Figure | undefined {
  return LESSONS.flatMap((lesson) => lesson.steps).find((step) => step.figure?.title.startsWith(start))
    ?.figure;
}

/** Runs a design and returns the latest 10-second window of its metrics. */
function measure(draft: Design, seed: number, runSeconds: number) {
  const parsed = parseDesign(draft);
  if (!parsed.ok) throw new Error(parsed.errors.join("; "));
  const run = new LiveRun(parsed.design, { seed });
  run.advance(seconds(runSeconds));
  return run.metrics(10);
}

describe("LESSONS", () => {
  it("lists lessons from the lowest level up, each level with a name", () => {
    const levels = LESSONS.map((lesson) => lesson.level);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    for (const level of levels) expect(LESSON_LEVELS, `level ${level}`).toHaveProperty(String(level));
  });

  it("gives every lesson its own id", () => {
    const ids = LESSONS.map((lesson) => lesson.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("shows a latency chart that matches the simulator", () => {
    const figure = figureTitled("Slowest requests");
    expect(figure?.points).toHaveLength(LATENCY_CURVE_RATES.length);
    const median = (values: number[]) => [...values].sort((a, b) => a - b)[1] ?? Number.NaN;
    LATENCY_CURVE_RATES.forEach((rate, i) => {
      const oneServer = {
        schemaVersion: 2,
        nodes: [clients(rate), server("api", 4)],
        edges: [edge("users", "api")],
      };
      const runs = [1, 2, 3].map((seed) => {
        const metrics = measure(oneServer as Design, seed, 40);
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

  it("shows a cache hit rate chart that matches the simulator", () => {
    const figure = figureTitled("Hit rate as the cache");
    const lesson = LESSONS.find((l) => l.id === "lesson-07-cache-hit-rate");
    expect(figure?.points).toHaveLength(CACHE_CURVE_SIZES.length);
    CACHE_CURVE_SIZES.forEach((size, i) => {
      const sized = lesson?.startingDesign.nodes.map((node) =>
        node.type === "cache" ? { ...node, capacityItems: size } : node,
      );
      const metrics = measure({ ...(lesson?.startingDesign as Design), nodes: sized ?? [] }, 1, 90);
      const hitRate = (metrics.nodes.find((node) => node.type === "cache")?.hitRate ?? 0) * 100;
      expect(figure?.points[i]?.x).toBe(size / 1000);
      expect(Math.abs((figure?.points[i]?.y ?? 0) - hitRate)).toBeLessThan(1);
    });
  });
});
