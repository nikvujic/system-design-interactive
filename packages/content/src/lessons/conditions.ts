import { type Condition, type Design, parseDesign } from "@sdi/schema";

/**
 * The live numbers a lesson condition can look at: the latest metrics window of the practice run.
 * The engine's `LiveMetrics` has this shape, so it can be passed as it is.
 */
export interface LessonMetrics {
  timeSeconds: number;
  errorRate: number;
  requests: { completed: number; rejected: number };
  throughputPerSecond: number;
  latency?: { p99Ms: number } | undefined;
  jobErrorRate?: number | undefined;
  nodes: readonly {
    id: string;
    type: string;
    utilization?: number;
    hitRate?: number;
    staleReadShare?: number;
    searchLagMs?: number;
    lateDroppedShare?: number;
    resultDelayMs?: number;
    queueLength?: number;
    waitingForRow?: number;
    oldestJobAgeMs?: number;
    retriesPerSecond?: number;
    serversRunning?: number;
    serversStarting?: number;
    completedPerSecond?: number;
    instancesWarm?: number;
    down?: boolean;
    slowerBy?: number;
    downForSeconds?: number;
    slowedForSeconds?: number;
  }[];
}

/** Whether a value lies within the bounds given; a missing value never does. */
function within(value: number | undefined, bounds: { above?: number; below?: number }): boolean {
  if (value === undefined) return false;
  if (bounds.above !== undefined && !(value > bounds.above)) return false;
  if (bounds.below !== undefined && !(value < bounds.below)) return false;
  return true;
}

/** The seconds of the run that live metrics cover. */
const METRICS_WINDOW_SECONDS = 5;

/** Whether a condition asks for something to stay low, such as errors. */
const staysLow = (condition: Condition) =>
  (condition.kind === "metric" || condition.kind === "nodeMetric") && condition.below !== undefined;

/**
 * Whether a lesson task's condition holds for the design being edited and, for conditions about the
 * run, the latest metrics (`undefined` while nothing has run). Conditions about the run never hold
 * without metrics. Something that has to stay low in an outage is judged only once the metrics cover nothing but
 * the outage: at its first moment they still show how things were before.
 */
export function conditionMet(
  condition: Condition,
  design: Design,
  metrics: LessonMetrics | undefined,
  outageSeconds = 0,
): boolean {
  switch (condition.kind) {
    case "node": {
      const count = design.nodes.filter((node) => node.type === condition.type).length;
      return count >= (condition.min ?? 1) && count <= (condition.max ?? Number.POSITIVE_INFINITY);
    }
    case "connection": {
      const type = (id: string) => design.nodes.find((node) => node.id === id)?.type;
      const connects = (id: string) =>
        design.edges.some((edge) => edge.from === id && type(edge.to) === condition.to);
      const sources = design.nodes.filter((node) => node.type === condition.from);
      if (condition.nodes)
        return condition.nodes.every((id) => sources.some((node) => node.id === id) && connects(id));
      return condition.every
        ? sources.length > 0 && sources.every((node) => connects(node.id))
        : sources.some((node) => connects(node.id));
    }
    case "connectionBetween":
      return (
        design.edges.some((edge) => edge.from === condition.from && edge.to === condition.to) ===
        condition.exists
      );
    case "setting":
      return design.nodes.some((node) => {
        if (node.type !== condition.type) return false;
        if (condition.node !== undefined && node.id !== condition.node) return false;
        const value = (node as Record<string, unknown>)[condition.field];
        if (condition.equals !== undefined && value !== condition.equals) return false;
        if (condition.atLeast !== undefined && !(typeof value === "number" && value >= condition.atLeast))
          return false;
        if (condition.atMost !== undefined && !(typeof value === "number" && value <= condition.atMost))
          return false;
        return true;
      });
    case "runs":
      return parseDesign(design).ok;
    case "runFor":
      return metrics !== undefined && metrics.timeSeconds >= condition.seconds;
    case "metric": {
      if (!metrics) return false;
      const finished = metrics.requests.completed + metrics.requests.rejected;
      const value =
        condition.metric === "errorRate"
          ? finished > 0
            ? metrics.errorRate
            : undefined
          : condition.metric === "latencyP99Ms"
            ? metrics.latency?.p99Ms
            : condition.metric === "jobErrorRate"
              ? metrics.jobErrorRate
              : metrics.throughputPerSecond;
      return within(value, condition);
    }
    case "nodeMetric":
      return (
        metrics?.nodes.some(
          (node) => node.type === condition.type && within(node[condition.metric], condition),
        ) ?? false
      );
    case "outage":
      return (
        metrics?.nodes.some(
          (node) =>
            ((condition.slow ? node.slowedForSeconds : node.downForSeconds) ?? 0) >= outageSeconds &&
            (condition.slow ? (node.slowerBy ?? 1) > 1 : node.down === true) &&
            (condition.type === undefined || node.type === condition.type) &&
            (condition.node === undefined || node.id === condition.node),
        ) ?? false
      );
    case "all":
      return condition.conditions.every((inner) =>
        conditionMet(
          inner,
          design,
          metrics,
          condition.conditions.some(staysLow) ? METRICS_WINDOW_SECONDS : outageSeconds,
        ),
      );
  }
}
