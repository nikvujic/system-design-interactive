import type { LiveMetrics, Trace } from "@sdi/engine";
import type { Design, RecordedChange, SharedRun } from "@sdi/schema";

/**
 * Messages between the page and the simulation worker. Every message that crosses between the
 * two threads is listed here, so both sides agree on the shapes.
 */

/** Page -> worker. */
export type ToWorker =
  /**
   * Start a new run of a validated design. Replaces any current run; starts paused at normal speed. The
   * changes of a recorded run, if given, are made again at their simulated times.
   */
  | { type: "load"; design: Design; seed: number; changes?: readonly RecordedChange[] }
  | { type: "play" }
  | { type: "pause" }
  /** Simulated seconds per wall-clock second: 1 is real time, 10 is ten times faster. */
  | { type: "setSpeed"; speed: number }
  | { type: "setRequestsPerSecond"; nodeId: string; requestsPerSecond: number }
  /** Take an external service or a database down, or crash a server, or bring any of them back. */
  | { type: "setOutage"; nodeId: string; down: boolean }
  /** Make a server, a database or an external service take `factor` times as long; 1 is normal speed. */
  | { type: "setSlowerBy"; nodeId: string; factor: number }
  /**
   * Apply a design whose structure matches the current run's (`structureKey`) to that run, keeping
   * its time, requests, queues and caches. Only settings such as cores or a cache's size differ.
   */
  | { type: "retune"; design: Design }
  /** Ask for the current run's recording. */
  | { type: "getRecording" };

/** Worker -> page. */
export type FromWorker =
  /** The latest metrics, and the traces of the sampled requests that finished since the last update. */
  | { type: "metrics"; playing: boolean; metrics: LiveMetrics; traces: Trace[] }
  /** The current run so far, to be played again. */
  | { type: "recording"; run: SharedRun }
  | { type: "error"; message: string };
