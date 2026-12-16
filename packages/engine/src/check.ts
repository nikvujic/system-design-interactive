import type { Design, Scenario, Target, TargetMetric } from "@sdi/schema";
import { designCost } from "./cost";
import { type RunResult, runScenario } from "./run-design";

/** What to check a design against: scenarios, the seeds to run each with, and the targets. */
export interface CheckSpec {
  scenarios: readonly Scenario[];
  seeds: readonly number[];
  targets: readonly Target[];
}

export interface TargetResult extends Target {
  /** The worst value over the seeds, or `undefined` when there was nothing to measure. */
  value: number | undefined;
  met: boolean;
}

export interface ScenarioCheck {
  name: string;
  passed: boolean;
  targets: TargetResult[];
}

export interface CheckResult {
  passed: boolean;
  scenarios: ScenarioCheck[];
}

/** A run's value for a target, or `undefined` when no request finished to measure latency. */
function measure(metric: TargetMetric, run: RunResult, design: Design): number | undefined {
  switch (metric) {
    case "latencyP99Ms":
      return run.latency?.p99Ms;
    case "errorRate":
      return run.errorRate;
    case "monthlyCost":
      return designCost(design).monthly;
  }
}

/**
 * Runs a design through every scenario with every seed and checks the targets. A scenario passes
 * when every target holds for every seed, so each target reports its worst value over the seeds: a
 * design that only passes with a lucky seed has no headroom. The design passes when every scenario does.
 */
export function checkDesign(design: Design, spec: CheckSpec): CheckResult {
  const scenarios = spec.scenarios.map((scenario): ScenarioCheck => {
    const runs = spec.seeds.map((seed) => runScenario(design, scenario, seed));
    const targets = spec.targets.map((target): TargetResult => {
      const values = runs.map((run) => measure(target.metric, run, design));
      const value = values.some((v) => v === undefined) ? undefined : Math.max(...(values as number[]));
      return { ...target, value, met: value !== undefined && value < target.max };
    });
    return { name: scenario.name, passed: targets.every((t) => t.met), targets };
  });
  return { passed: scenarios.every((s) => s.passed), scenarios };
}
