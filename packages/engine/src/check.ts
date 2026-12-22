import type { Design, Scenario, Target, TargetMetric, WorkerNode } from "@sdi/schema";
import { type Bottleneck, findBottleneck } from "./bottleneck";
import { runCost } from "./cost";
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
  /** For a failed scenario: what held the design back in its worst run (most errors, then slowest). */
  bottleneck?: Bottleneck;
}

export interface CheckResult {
  passed: boolean;
  scenarios: ScenarioCheck[];
}

/** Whether any job or event was handed over, so that a design without its background work does not pass as quick. */
function tookJobs(run: RunResult): boolean {
  return run.nodes.some(
    (node) => (node.type === "queue" || node.type === "stream") && (node.completed ?? 0) > 0,
  );
}

/** A run's value for a target, or `undefined` when there was nothing to measure, such as no request that finished. */
function measure(metric: TargetMetric, run: RunResult, design: Design): number | undefined {
  switch (metric) {
    case "latencyP99Ms":
      return run.latency?.p99Ms;
    case "errorRate":
      return run.errorRate;
    case "monthlyCost":
      // A worker on a schedule has no price until a whole period was measured, and must not pass as free.
      return run.nodes.some((node) => node.scheduled && node.paidCores === undefined)
        ? undefined
        : runCost(design, run);
    case "jobWaitMs":
      return tookJobs(run) ? run.longestJobWaitMs : undefined;
    case "jobErrorRate":
      return tookJobs(run) ? run.jobErrorRate : undefined;
    case "staleReadShare":
      return run.staleReadShare;
    case "wentWithoutShare":
      return run.wentWithoutShare;
    case "lostWrites":
      return run.lostWrites;
    case "searchLagMs":
      return run.searchLagMs;
    case "lateDroppedShare":
      return run.lateDroppedShare;
    case "resultDelayMs":
      return run.resultDelayMs;
  }
}

/**
 * Runs a design through every scenario with every seed and checks the targets. A scenario passes
 * when every target holds for every seed, so each target reports its worst value over the seeds: a
 * design that only passes with a lucky seed has no headroom. The design passes when every scenario does.
 */
export function checkDesign(design: Design, spec: CheckSpec): CheckResult {
  // With nothing to run, every target would hold trivially; that must not read as a pass.
  if (spec.scenarios.length === 0 || spec.seeds.length === 0) {
    throw new RangeError("checkDesign needs at least one scenario and one seed");
  }
  const scenarios = spec.scenarios.map((scenario): ScenarioCheck => {
    const runs = spec.seeds.map((seed) => runScenario(design, scenario, seed));
    const targets = spec.targets.map((target): TargetResult => {
      const values = runs.map((run) => measure(target.metric, run, design));
      const value = values.some((v) => v === undefined) ? undefined : Math.max(...(values as number[]));
      return { ...target, value, met: value !== undefined && value < target.max };
    });
    const passed = targets.every((t) => t.met);
    if (passed) return { name: scenario.name, passed, targets };
    const worst = runs.reduce((a, b) => (worse(b, a) ? b : a));
    const bottleneck =
      lateRuns(design, worst, targets) ?? wrongWait(design, worst, targets) ?? findBottleneck(worst);
    return { name: scenario.name, passed, targets, ...(bottleneck && { bottleneck }) };
  });
  return { passed: scenarios.every((s) => s.passed), scenarios };
}

/**
 * The worker whose wait for late events makes a run miss its targets, when only targets on window counts (and
 * cost) are missed: the wait alone takes longer than results may, or results are on time and too many events
 * are dropped. A worker that is behind drops no more events, so load never explains dropped ones.
 */
function wrongWait(design: Design, run: RunResult, targets: readonly TargetResult[]): Bottleneck | undefined {
  const missed = new Map(targets.filter((t) => !t.met).map((t) => [t.metric, t]));
  const others = [...missed.keys()].filter(
    (metric) => !["lateDroppedShare", "resultDelayMs", "monthlyCost"].includes(metric),
  );
  if (others.length > 0) return undefined;
  const cause = (nodeId: string, kind: Bottleneck["kind"]) => ({ nodeId, kind, utilization: 0, rejected: 0 });
  const late = missed.get("resultDelayMs");
  if (late) {
    const waits = design.nodes.find(
      (node) =>
        node.type === "worker" && node.windowSeconds > 0 && node.waitForLateSeconds * 1000 >= late.max,
    );
    if (waits) return cause(waits.id, "closes_late");
    const rare = design.nodes.find(
      (node) =>
        node.type === "worker" && node.windowSeconds > 0 && scheduledDelaySeconds(node) * 1000 >= late.max,
    );
    return rare && cause(rare.id, "starts_rarely");
  }
  if (!missed.has("lateDroppedShare")) return undefined;
  const dropped = (node: RunResult["nodes"][number]) => node.lateDroppedShare ?? 0;
  const worst = run.nodes.reduce((a, b) => (dropped(b) > dropped(a) ? b : a));
  return dropped(worst) > 0 ? cause(worst.id, "closes_early") : undefined;
}

/**
 * Why work waited longer than it may, when only targets on that wait (and cost) are missed and the workers that
 * should have taken it run on a schedule. A schedule that alone makes work wait that long is the cause; if it
 * would do, its runs take too long. Then the cause is what slows them, such as a full database, or else the queue
 * or stream is behind.
 */
function lateRuns(design: Design, run: RunResult, targets: readonly TargetResult[]): Bottleneck | undefined {
  const missed = targets.filter((target) => !target.met);
  const late = missed.find((target) => target.metric === "jobWaitMs");
  if (late?.value === undefined) return undefined;
  if (missed.some(({ metric }) => !["jobWaitMs", "monthlyCost"].includes(metric))) return undefined;
  const waited = (node: RunResult["nodes"][number]) => node.longestJobWaitMs ?? 0;
  const source = run.nodes.reduce((a, b) => (waited(b) > waited(a) ? b : a));
  const sourceNode = design.nodes.find((node) => node.id === source.id);
  const connected = design.nodes.filter(
    (node): node is WorkerNode =>
      node.type === "worker" && design.edges.some((edge) => edge.from === source.id && edge.to === node.id),
  );
  // Workers of a stream beyond its partitions read nothing.
  const workers = sourceNode?.type === "stream" ? connected.slice(0, sourceNode.partitions) : connected;
  if (workers.length === 0) return undefined;
  const tooRare = (worker: WorkerNode) => periodSeconds(worker) * 1000 >= late.max;
  // Any worker can take a queue's job, so the most frequent one decides; a stream's event has only its own.
  const rare =
    sourceNode?.type === "stream"
      ? workers.find(tooRare)
      : workers.every(tooRare)
        ? workers.reduce((a, b) => (periodSeconds(b) < periodSeconds(a) ? b : a))
        : undefined;
  if (rare) return { nodeId: rare.id, kind: "starts_rarely", utilization: 0, rejected: 0 };
  if (workers.some((worker) => worker.runEverySeconds === 0)) return undefined;
  const held = findBottleneck({ nodes: run.nodes.filter((node) => node.id !== source.id) });
  if (held && held.kind !== "busy") return held;
  const full = fullDuringRuns(design, run, workers);
  if (full) return full;
  return { nodeId: source.id, kind: "behind", utilization: 0, rejected: 0 };
}

/**
 * The component that was full while these workers ran, such as the database they write to. Between runs nothing
 * calls on it, so over the whole run it looks half idle: it was full if it was busy for as long as the workers
 * were, who keep a core while they wait for it. Only told for a component that nothing else calls.
 */
function fullDuringRuns(design: Design, run: RunResult, workers: WorkerNode[]): Bottleneck | undefined {
  const ids = new Set(workers.map((worker) => worker.id));
  const busy = (id: string) => run.nodes.find((node) => node.id === id)?.utilization ?? 0;
  const running = Math.max(...workers.map((worker) => busy(worker.id)));
  const full = design.nodes.find((node) => {
    const callers = design.edges.filter((edge) => edge.to === node.id);
    const onlyTheirs = callers.length > 0 && callers.every((edge) => ids.has(edge.from));
    return onlyTheirs && running > 0 && busy(node.id) >= 0.9 * running;
  });
  return full && { nodeId: full.id, kind: "saturated", utilization: 1, rejected: 0 };
}

/**
 * How far apart a worker's runs begin at least, which is how long work that just misses one waits: a run due
 * during another one's startup is left out. 0 for a worker that is always on.
 */
function periodSeconds({ runEverySeconds: every, startupSeconds }: WorkerNode): number {
  return every === 0 ? 0 : every * Math.max(1, Math.ceil(startupSeconds / every));
}

/**
 * How long after its window ended a count comes out because of the schedule, however fast the worker reads. A count
 * is due once the wait for late events is over, and comes out when the next run begins its work. Windows end at
 * every multiple of their length, so against the period they fall at multiples of the greatest common divisor
 * of the two, and the one that just misses a run waits longest. 0 for a worker that is always on.
 */
function scheduledDelaySeconds(worker: WorkerNode): number {
  const period = periodSeconds(worker);
  if (period === 0) return 0;
  const step = greatestCommonDivisor(worker.windowSeconds, period);
  const ahead = (worker.startupSeconds - worker.waitForLateSeconds) % step;
  return worker.waitForLateSeconds + period - step + (ahead < 0 ? ahead + step : ahead);
}

function greatestCommonDivisor(a: number, b: number): number {
  return b === 0 ? a : greatestCommonDivisor(b, a % b);
}

/** Whether run `a` went worse than run `b`: more errors, or as many and a slower p99. */
function worse(a: RunResult, b: RunResult): boolean {
  if (a.errorRate !== b.errorRate) return a.errorRate > b.errorRate;
  return (a.latency?.p99Ms ?? Number.POSITIVE_INFINITY) > (b.latency?.p99Ms ?? Number.POSITIVE_INFINITY);
}
