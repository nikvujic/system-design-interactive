import type { Design, Node, Scenario, Target, WorkerNode } from "@sdi/schema";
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
function measure({ metric, clients }: Target, run: RunResult, design: Design): number | undefined {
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
      if (clients !== undefined) return run.longestJobWaitMsOf[clients];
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
      const values = runs.map((run) => measure(target, run, design));
      const value = values.some((v) => v === undefined) ? undefined : Math.max(...(values as number[]));
      return { ...target, value, met: value !== undefined && value < target.max };
    });
    const passed = targets.every((t) => t.met);
    if (passed) return { name: scenario.name, passed, targets };
    const worst = runs.reduce((a, b) => (worse(b, a) ? b : a));
    const bottleneck =
      lateRuns(design, worst, targets) ??
      wrongWait(design, worst, targets) ??
      findBottleneck(worst, design.edges);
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
  const late = missed.get("resultDelayMs");
  if (late) {
    const waits = design.nodes.find(
      (node) =>
        node.type === "worker" && node.windowSeconds > 0 && node.waitForLateSeconds * 1000 >= late.max,
    );
    if (waits) return cause(waits.id, "closes_late");
    const delay = (node: { id: string }) => run.nodes.find(({ id }) => id === node.id)?.resultDelayMs ?? 0;
    const slowest = design.nodes
      .filter((node): node is WorkerNode => node.type === "worker" && node.windowSeconds > 0)
      .reduce<WorkerNode | undefined>((a, b) => (a && delay(a) >= delay(b) ? a : b), undefined);
    if (!slowest || slowest.runEverySeconds === 0) return undefined;
    if (scheduledDelaySeconds(slowest, run) * 1000 >= late.max) return cause(slowest.id, "starts_rarely");
    const source = design.nodes.find(({ id }) =>
      design.edges.some((edge) => edge.from === id && edge.to === slowest.id),
    );
    if (!source) return undefined;
    // Something the slowest calls may be full only because of the others, so they all count as using it.
    const scheduled = workersOf(design, source).filter((worker) => worker.runEverySeconds > 0);
    return slowRuns(design, run, source, scheduled, [slowest]);
  }
  if (!missed.has("lateDroppedShare")) return undefined;
  const dropped = (node: RunResult["nodes"][number]) => node.lateDroppedShare ?? 0;
  const worst = run.nodes.reduce((a, b) => (dropped(b) > dropped(a) ? b : a));
  return dropped(worst) > 0 ? cause(worst.id, "closes_early") : undefined;
}

/**
 * Why work waited longer than it may, when only targets on that wait (and cost) are missed and the workers that
 * should have taken it run on a schedule: a schedule that alone makes work wait that long, or else runs that take
 * too long.
 */
function lateRuns(design: Design, run: RunResult, targets: readonly TargetResult[]): Bottleneck | undefined {
  const missed = targets.filter((target) => !target.met);
  const late = missed.find((target) => target.metric === "jobWaitMs");
  if (late?.value === undefined) return undefined;
  if (missed.some(({ metric }) => !["jobWaitMs", "monthlyCost"].includes(metric))) return undefined;
  const { clients } = late;
  const waited = (node: RunResult["nodes"][number]) =>
    (clients === undefined ? node.longestJobWaitMs : node.longestJobWaitMsOf?.[clients]) ?? 0;
  const { id } = run.nodes.reduce((a, b) => (waited(b) > waited(a) ? b : a));
  const source = design.nodes.find((node) => node.id === id)!;
  const workers = workersOf(design, source);
  if (workers.length === 0) return undefined;
  const tooRare = (worker: WorkerNode) => periodSeconds(worker) * 1000 >= late.max;
  // Any worker can take a queue's job, so the most frequent one decides; a stream's event has only its own.
  const rare =
    source.type === "stream"
      ? workers.find(tooRare)
      : workers.every(tooRare)
        ? workers.reduce((a, b) => (periodSeconds(b) < periodSeconds(a) ? b : a))
        : undefined;
  if (rare) return cause(rare.id, "starts_rarely");
  return workers.every((worker) => worker.runEverySeconds > 0)
    ? slowRuns(design, run, source, workers)
    : undefined;
}

/** The workers that take work from a queue or stream; those of a stream beyond its partitions get none. */
function workersOf(design: Design, source: Node): WorkerNode[] {
  const workers = design.nodes.filter(
    (node): node is WorkerNode =>
      node.type === "worker" && design.edges.some((edge) => edge.from === source.id && edge.to === node.id),
  );
  return source.type === "stream" ? workers.slice(0, source.partitions) : workers;
}

/**
 * What makes the runs of these scheduled workers take too long: something they call that fails or is full, or
 * else there is more work in their queue or stream than they get through. Between runs nothing uses what only they
 * call, so over the whole run it looks half idle: it was full if it was busy nearly all the time they worked.
 * Only what the `late` ones among them call can be the cause.
 */
function slowRuns(
  design: Design,
  run: RunResult,
  source: Node,
  workers: WorkerNode[],
  late: WorkerNode[] = workers,
): Bottleneck {
  const ids = new Set(workers.map((worker) => worker.id));
  const called = run.nodes.filter((node) =>
    design.edges.some((edge) => edge.to === node.id && late.some(({ id }) => id === edge.from)),
  );
  const held = findBottleneck({ nodes: called }, design.edges);
  if (held && held.kind !== "busy") return held;
  const working = coveredShare(run.nodes.flatMap((node) => (ids.has(node.id) ? (node.worked ?? []) : [])));
  const full = called.find(
    (node) =>
      working > 0 &&
      (node.utilization ?? 0) >= 0.9 * working &&
      design.edges.every((edge) => edge.to !== node.id || ids.has(edge.from)),
  );
  return full ? { ...cause(full.id, "saturated"), utilization: 1 } : cause(source.id, "behind");
}

/** How much of a run these spans cover together, counting where they overlap once. */
function coveredShare(spans: { from: number; to: number }[]): number {
  let covered = 0;
  let upTo = 0;
  for (const { from, to } of [...spans].sort((a, b) => a.from - b.from)) {
    covered += Math.max(0, to - Math.max(from, upTo));
    upTo = Math.max(upTo, to);
  }
  return covered;
}

/**
 * How far apart a worker's runs begin at least, which is how long work that just misses one waits: runs due before
 * another has started are left out. 0 for a worker that is always on.
 */
function periodSeconds({ runEverySeconds: every, startupSeconds }: WorkerNode): number {
  return every === 0 ? 0 : every * (Math.floor(startupSeconds / every) + 1);
}

/**
 * The longest after its window ended that a count comes out because of the schedule, however fast the worker reads,
 * over the windows that end in the measured part of a run. A count is due once the wait for late events is over,
 * and comes out when the next run begins its work; one still waiting when the run ends has waited until then.
 */
function scheduledDelaySeconds(worker: WorkerNode, run: RunResult): number {
  const { windowSeconds, waitForLateSeconds, runEverySeconds, startupSeconds } = worker;
  const period = periodSeconds(worker);
  let begins = runEverySeconds + startupSeconds;
  let longest = 0;
  const first = Math.max(1, Math.ceil(run.warmupSeconds / windowSeconds)) * windowSeconds;
  for (let end = first; end + waitForLateSeconds <= run.durationSeconds; end += windowSeconds) {
    while (begins < end + waitForLateSeconds) begins += period;
    longest = Math.max(longest, Math.min(begins, run.durationSeconds) - end);
  }
  return longest;
}

function cause(nodeId: string, kind: Bottleneck["kind"]): Bottleneck {
  return { nodeId, kind, utilization: 0, rejected: 0 };
}

/** Whether run `a` went worse than run `b`: more errors, or as many and a slower p99. */
function worse(a: RunResult, b: RunResult): boolean {
  if (a.errorRate !== b.errorRate) return a.errorRate > b.errorRate;
  return (a.latency?.p99Ms ?? Number.POSITIVE_INFINITY) > (b.latency?.p99Ms ?? Number.POSITIVE_INFINITY);
}
