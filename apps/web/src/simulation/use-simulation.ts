import { type LiveMetrics, structureKey } from "@sdi/engine";
import { canGoDown, canSlowDown, type Design, type RecordedChange, type SharedRun } from "@sdi/schema";
import { useEffect, useRef, useState } from "react";
import { LiveStore } from "../canvas/live-store";
import { MetricsHistory } from "../charts/metrics-history";
import { RecentTraces } from "../charts/traces";
import type { FromWorker, ToWorker } from "./protocol";

export interface SimulationState {
  metrics: LiveMetrics | undefined;
  playing: boolean;
  /** Simulated seconds per wall-clock second. */
  speed: number;
  error: string | undefined;
  /** The latest metrics for the canvas, which subscribes per node and connection. */
  live: LiveStore;
  /** The current run's metrics over time, for the charts. */
  history: MetricsHistory;
  /** Traces of sampled requests from the current run's last few seconds. */
  traces: RecentTraces;
  play(): void;
  pause(): void;
  /** Starts the design again from time 0, paused, at normal speed, with the clients' current traffic. */
  restart(): void;
  setSpeed(speed: number): void;
  /** Changes a clients node's traffic in the running simulation only, such as while a slider is dragged. */
  setRequestsPerSecond(nodeId: string, requestsPerSecond: number): void;
  /**
   * Takes an external service down in the simulation, or brings it back. It stays down when a change to the
   * design starts a new run, until it is brought back or the run is restarted.
   */
  setOutage(nodeId: string, down: boolean): void;
  /** Slows a server, a database or an external service in the simulation; 1 is normal speed. Kept like an outage. */
  setSlowerBy(nodeId: string, factor: number): void;
  /** Call when a service gets a new name, so that it stays down in the run this starts. */
  renameOutage(from: string, to: string): void;
  /** Brings every service back, at normal speed. */
  endOutages(): void;
  /** The current run so far, to be played again; `undefined` without a design that can run. */
  recording(): Promise<SharedRun | undefined>;
}

const NO_CHANGES: readonly RecordedChange[] = [];

/**
 * Runs `design` in a Web Worker and returns its latest metrics, which update about once a
 * second while playing. A design that only changes settings, such as cores or a cache's size, is
 * applied to the running simulation, which keeps its time, queues and caches. A design with a
 * different structure (components or connections added or removed, or settings that decide how the
 * simulation is built, such as shards) starts a new run from time 0; if the previous run was playing,
 * the new one plays too, at the same speed. After an edit, the charts carry on from the old run, with
 * the change marked; a newly loaded design (`loads` counts them) starts them again. With no design (one that cannot run), there is no worker
 * and no metrics.
 *
 * `rates` are the clients' request rates by node id. They are applied to the running simulation
 * when they change, and to every new run, so traffic never needs a restart. `changes` are those of a
 * recorded run of the design, made again at their times in every run.
 */
export function useSimulation(
  design: Design | undefined,
  rates: Record<string, number>,
  loads = 0,
  seed = 1,
  changes = NO_CHANGES,
): SimulationState {
  const worker = useRef<Worker | undefined>(undefined);
  const [metrics, setMetrics] = useState<LiveMetrics>();
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeedState] = useState(1);
  // Read when a new run starts, without making the run depend on them.
  const continueRun = useRef({ playing: false, speed: 1 });
  /** The external services taken down by hand. */
  const outages = useRef(new Set<string>());
  /** The nodes slowed by hand, and how many times as long they take. */
  const slowed = useRef(new Map<string, number>());
  const currentRates = useRef(rates);
  currentRates.current = rates;
  const script = useRef(changes);
  script.current = changes;
  /** Those waiting for the run's recording. */
  const wantRecording = useRef<((run: SharedRun | undefined) => void)[]>([]);
  const [error, setError] = useState<string>();
  // One store for the hook's whole life; useState's initializer runs only on the first render.
  const [live] = useState(() => new LiveStore());
  const [history] = useState(() => new MetricsHistory());
  const [traces] = useState(() => new RecentTraces());
  // A new run starts only when the structure changes; the newest design is read when it does.
  const structure = design ? structureKey(design) : undefined;
  const latestDesign = useRef(design);
  latestDesign.current = design;
  /** The design the worker is running, to tell a settings change from the one it already has. */
  const running = useRef<Design | undefined>(undefined);
  // An edit that changes the structure carries the charts on; a design loaded in its place starts them
  // again. `seenLoads` follows `loads` (in an effect below this one), so a run started in the same render
  // as a load sees the difference.
  const latestLoads = useRef(loads);
  latestLoads.current = loads;
  const seenLoads = useRef(loads);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a run is rebuilt when its structure changes; settings changes are sent to it below.
  useEffect(() => {
    const design = latestDesign.current;
    running.current = design;
    live.set(undefined, false);
    const loaded = seenLoads.current !== latestLoads.current;
    seenLoads.current = latestLoads.current;
    // A design that cannot run for a moment, as while a component is half connected, keeps the charts.
    if (loaded) history.clear();
    else if (design) history.continueAfterChange();
    traces.clear();
    setMetrics(undefined);
    setPlaying(false);
    setError(undefined);
    if (!design) {
      continueRun.current.playing = false;
      return;
    }
    const instance = new Worker(new URL("./simulation.worker.ts", import.meta.url), { type: "module" });
    instance.onmessage = (event: MessageEvent<FromWorker>) => {
      const message = event.data;
      if (message.type === "metrics") {
        setMetrics(message.metrics);
        setPlaying(message.playing);
        continueRun.current.playing = message.playing;
        live.set(message.metrics, message.playing);
        history.add(message.metrics);
        traces.add(message.traces, Math.round(message.metrics.timeSeconds * 1_000_000));
      } else if (message.type === "recording") {
        for (const answer of wantRecording.current.splice(0)) answer(message.run);
      } else {
        setError(message.message);
      }
    };
    instance.postMessage(loadMessage(design, seed, currentRates.current, script.current));
    // Loading resets the worker to normal speed; the speed shown in the dock carries over.
    instance.postMessage({ type: "setSpeed", speed: continueRun.current.speed } satisfies ToWorker);
    for (const nodeId of outages.current) {
      if (design.nodes.some((node) => node.id === nodeId && canGoDown(node)))
        instance.postMessage({ type: "setOutage", nodeId, down: true } satisfies ToWorker);
      else outages.current.delete(nodeId);
    }
    for (const [nodeId, factor] of slowed.current) {
      if (design.nodes.some((node) => node.id === nodeId && canSlowDown(node)))
        instance.postMessage({ type: "setSlowerBy", nodeId, factor } satisfies ToWorker);
      else slowed.current.delete(nodeId);
    }
    if (continueRun.current.playing) instance.postMessage({ type: "play" } satisfies ToWorker);
    worker.current = instance;
    return () => {
      instance.terminate();
      worker.current = undefined;
      for (const answer of wantRecording.current.splice(0)) answer(undefined);
    };
  }, [structure, seed, live, history]);

  // A design loaded with the same structure keeps its run, and later edits carry on from it.
  useEffect(() => {
    seenLoads.current = loads;
  }, [loads]);

  useEffect(() => {
    if (!design || !worker.current || running.current === design) return;
    running.current = design;
    worker.current.postMessage({
      type: "retune",
      design: withRates(design, currentRates.current),
    } satisfies ToWorker);
  }, [design]);

  useEffect(() => {
    for (const [nodeId, requestsPerSecond] of Object.entries(rates))
      worker.current?.postMessage({
        type: "setRequestsPerSecond",
        nodeId,
        requestsPerSecond,
      } satisfies ToWorker);
  }, [rates]);

  const send = (message: ToWorker) => worker.current?.postMessage(message);
  const setOutage = (nodeId: string, down: boolean) => {
    if (down) outages.current.add(nodeId);
    else outages.current.delete(nodeId);
    send({ type: "setOutage", nodeId, down });
  };
  const setSlowerBy = (nodeId: string, factor: number) => {
    if (factor > 1) slowed.current.set(nodeId, factor);
    else slowed.current.delete(nodeId);
    send({ type: "setSlowerBy", nodeId, factor });
  };
  return {
    metrics,
    playing,
    speed,
    error,
    live,
    history,
    traces,
    play: () => send({ type: "play" }),
    pause: () => {
      // Now, not when the worker answers: the design may be replaced before that, and its run must not play.
      continueRun.current.playing = false;
      send({ type: "pause" });
    },
    restart: () => {
      setError(undefined);
      setSpeedState(1);
      continueRun.current = { playing: false, speed: 1 };
      outages.current.clear();
      slowed.current.clear();
      history.clear();
      if (design) send(loadMessage(design, seed, currentRates.current, script.current));
    },
    setSpeed: (next) => {
      setSpeedState(next);
      continueRun.current.speed = next;
      send({ type: "setSpeed", speed: next });
    },
    setRequestsPerSecond: (nodeId, requestsPerSecond) =>
      send({ type: "setRequestsPerSecond", nodeId, requestsPerSecond }),
    setOutage,
    setSlowerBy,
    renameOutage: (from, to) => {
      if (outages.current.delete(from)) outages.current.add(to);
      const factor = slowed.current.get(from);
      if (factor !== undefined) {
        slowed.current.delete(from);
        slowed.current.set(to, factor);
      }
    },
    recording: () =>
      new Promise((resolve) => {
        if (!worker.current) return resolve(undefined);
        wantRecording.current.push(resolve);
        send({ type: "getRecording" });
      }),
    endOutages: () => {
      for (const nodeId of [...outages.current]) setOutage(nodeId, false);
      for (const nodeId of [...slowed.current.keys()]) setSlowerBy(nodeId, 1);
    },
  };
}

/**
 * Starts a run of `design` with the clients' current rates. The design object can be older than the
 * rates (it is only replaced when something other than traffic changes), so the rates are written
 * into it first; the run is then the same as one of the saved design.
 */
export function loadMessage(
  design: Design,
  seed: number,
  rates: Record<string, number>,
  changes: readonly RecordedChange[] = NO_CHANGES,
): ToWorker {
  return { type: "load", design: withRates(design, rates), seed, ...(changes.length > 0 && { changes }) };
}

/** The design with the clients' current rates written into it. */
function withRates(design: Design, rates: Record<string, number>): Design {
  return {
    ...design,
    nodes: design.nodes.map((node) =>
      node.type === "clients" && rates[node.id] !== undefined
        ? { ...node, requestsPerSecond: rates[node.id]! }
        : node,
    ),
  };
}
