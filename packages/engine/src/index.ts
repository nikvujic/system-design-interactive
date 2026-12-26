export { type Bottleneck, findBottleneck, type NodeLoad } from "./bottleneck";
export {
  type CheckResult,
  type CheckSpec,
  checkDesign,
  type ScenarioCheck,
  type TargetResult,
} from "./check";

import { DESIGN_SCHEMA_VERSION } from "@sdi/schema";

export { type BuildObservers, type BuiltDesign, buildDesign } from "./build-design";
export { type DesignCost, designCost, formatMonthly, type NodeCost, nodeCost, PRICES, runCost } from "./cost";
export { EventQueue } from "./event-queue";
export { Histogram } from "./histogram";
export {
  LIVE_BUCKET,
  LIVE_MAX_WINDOW_SECONDS,
  type LiveEdgeMetrics,
  type LiveMetrics,
  type LiveNodeMetrics,
  LiveRun,
} from "./live-run";
export { LruCache } from "./lru-cache";
export { MAX_BUFFERED_PARTICLES, type Particle, ParticleSampler } from "./particles";
export { type ItemPicker, zipfPicker, zipfShares } from "./popularity";
export { createStream, RandomStream } from "./random";
export { type ReplicaTotals, Replication } from "./replication";
export {
  type LatencySummary,
  type NodeResult,
  type RunOptions,
  type RunResult,
  runDesign,
  runScenario,
  summarizeLatency,
} from "./run-design";
export { type Outcome, Server, type ServerConfig, type ServerStats, type SimRequest } from "./server";
export {
  constantServiceTime,
  exponentialServiceTime,
  lognormalServiceTime,
  type ServiceTime,
} from "./service-time";
export { type EventHandler, Simulation } from "./simulation";
export { type PoissonSource, startPoissonSource } from "./source";
export { structureKey } from "./structure";
export { MICROS_PER_MS, MICROS_PER_SECOND, type Micros, ms, seconds } from "./time";
export { type Trace, TraceSampler, type TraceSpan } from "./traces";
export { RAMP_STEP, type TrafficStep, trafficSchedule } from "./traffic";
export { TRAFFIC_PRICES, type TrafficCharge, trafficCharges } from "./traffic-cost";

/** Design format versions this engine can run. */
export const SUPPORTED_SCHEMA_VERSIONS: readonly number[] = [DESIGN_SCHEMA_VERSION];
