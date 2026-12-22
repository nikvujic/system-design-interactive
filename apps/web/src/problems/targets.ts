import type { Problem, Target, TargetMetric } from "@sdi/schema";

/** What each target measures, as shown next to its value. */
export const TARGET_LABEL: Record<TargetMetric, string> = {
  latencyP99Ms: "Latency p99",
  errorRate: "Error rate",
  monthlyCost: "Cost",
  jobWaitMs: "Longest job wait",
  jobErrorRate: "Failed jobs",
  staleReadShare: "Stale reads",
  wentWithoutShare: "Went without",
  lostWrites: "Writes lost",
  searchLagMs: "Longest search lag",
  lateDroppedShare: "Late events dropped",
  resultDelayMs: "Longest result delay",
};

/** A value of a target's metric with its unit: `18.4 ms`, `0.05%`, `$260/mo`, `2.5 s`. */
export function formatTargetValue(metric: TargetMetric, value: number): string {
  switch (metric) {
    case "latencyP99Ms":
      return `${value < 10 ? value.toFixed(1) : Math.round(value).toLocaleString("en-US")} ms`;
    case "errorRate":
    case "jobErrorRate":
    case "staleReadShare":
    case "wentWithoutShare":
    case "lateDroppedShare":
      return `${(value * 100).toFixed(value < 0.01 ? 2 : 1)}%`;
    case "monthlyCost":
      return `$${Math.round(value).toLocaleString("en-US")}/mo`;
    case "jobWaitMs":
    case "searchLagMs":
    case "resultDelayMs":
      return value < 1000 ? `${Math.round(value)} ms` : `${Number((value / 1000).toFixed(1))} s`;
    case "lostWrites":
      return Math.round(value).toLocaleString("en-US");
  }
}

/** The target as a limit: `< 20 ms`. */
export function formatLimit(target: Target): string {
  return `< ${formatTargetValue(target.metric, target.max)}`;
}

/** In plain words, what Check solution runs for a problem. */
export function checkDescription(problem: Problem): string {
  const names = [problem.visibleScenario, ...problem.hiddenScenarios].map((s) => s.name.toLowerCase());
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  const seeds = problem.seeds.length;
  return `Check solution runs ${list}, each with ${seeds} different random ${seeds === 1 ? "seed" : "seeds"}. A design passes only if every run meets every target.`;
}
