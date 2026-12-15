import type { LiveMetrics } from "@sdi/engine";
import type { Design } from "@sdi/schema";
import { useEffect, useRef, useState } from "react";
import { LiveStore } from "../canvas/live-store";
import { MetricsHistory } from "../charts/metrics-history";
import type { FromWorker, ToWorker } from "./protocol";

export interface SimulationState {
  metrics: LiveMetrics | undefined;
  playing: boolean;
  /** Simulated seconds per wall-clock second. */
  speed: number;
  error: string | undefined;
  /** Counts runs (restarts and design changes), so controls with their own state can reset with them. */
  runNumber: number;
  /** The latest metrics for the canvas, which subscribes per node and connection. */
  live: LiveStore;
  /** The current run's metrics over time, for the charts. */
  history: MetricsHistory;
  play(): void;
  pause(): void;
  /** Starts the design again from time 0, paused, at normal speed, with the clients' current traffic. */
  restart(): void;
  setSpeed(speed: number): void;
  /** Changes a clients node's traffic in the running simulation only, such as while a slider is dragged. */
  setRequestsPerSecond(nodeId: string, requestsPerSecond: number): void;
}

/**
 * Runs `design` in a Web Worker and returns its latest metrics, which update about once a
 * second while playing. A new design starts a new run from time 0; if the previous run was playing,
 * the new one plays too, at the same speed, so editing during a run feels live. With no design (one
 * that cannot run), there is no worker and no metrics.
 *
 * `rates` are the clients' request rates by node id. They are applied to the running simulation
 * when they change, and to every new run, so traffic never needs a restart.
 */
export function useSimulation(
  design: Design | undefined,
  rates: Record<string, number>,
  seed = 1,
): SimulationState {
  const worker = useRef<Worker | undefined>(undefined);
  const [metrics, setMetrics] = useState<LiveMetrics>();
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeedState] = useState(1);
  // Read when a new run starts, without making the run depend on them.
  const continueRun = useRef({ playing: false, speed: 1 });
  const currentRates = useRef(rates);
  currentRates.current = rates;
  const [error, setError] = useState<string>();
  const [runNumber, setRunNumber] = useState(0);
  // One store for the hook's whole life; useState's initializer runs only on the first render.
  const [live] = useState(() => new LiveStore());
  const [history] = useState(() => new MetricsHistory());

  useEffect(() => {
    live.set(undefined, false);
    history.clear();
    setMetrics(undefined);
    setPlaying(false);
    setError(undefined);
    setRunNumber((n) => n + 1);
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
      } else {
        setError(message.message);
      }
    };
    instance.postMessage(loadMessage(design, seed, currentRates.current));
    // Loading resets the worker to normal speed; the speed shown in the dock carries over.
    instance.postMessage({ type: "setSpeed", speed: continueRun.current.speed } satisfies ToWorker);
    if (continueRun.current.playing) instance.postMessage({ type: "play" } satisfies ToWorker);
    worker.current = instance;
    return () => {
      instance.terminate();
      worker.current = undefined;
    };
  }, [design, seed, live, history]);

  useEffect(() => {
    for (const [nodeId, requestsPerSecond] of Object.entries(rates))
      worker.current?.postMessage({
        type: "setRequestsPerSecond",
        nodeId,
        requestsPerSecond,
      } satisfies ToWorker);
  }, [rates]);

  const send = (message: ToWorker) => worker.current?.postMessage(message);
  return {
    metrics,
    playing,
    speed,
    error,
    runNumber,
    live,
    history,
    play: () => send({ type: "play" }),
    pause: () => send({ type: "pause" }),
    restart: () => {
      setError(undefined);
      setSpeedState(1);
      continueRun.current = { playing: false, speed: 1 };
      setRunNumber((n) => n + 1);
      history.clear();
      if (design) send(loadMessage(design, seed, currentRates.current));
    },
    setSpeed: (next) => {
      setSpeedState(next);
      continueRun.current.speed = next;
      send({ type: "setSpeed", speed: next });
    },
    setRequestsPerSecond: (nodeId, requestsPerSecond) =>
      send({ type: "setRequestsPerSecond", nodeId, requestsPerSecond }),
  };
}

/**
 * Starts a run of `design` with the clients' current rates. The design object can be older than the
 * rates (it is only replaced when something other than traffic changes), so the rates are written
 * into it first; the run is then the same as one of the saved design.
 */
export function loadMessage(design: Design, seed: number, rates: Record<string, number>): ToWorker {
  const withRates: Design = {
    ...design,
    nodes: design.nodes.map((node) =>
      node.type === "clients" && rates[node.id] !== undefined
        ? { ...node, requestsPerSecond: rates[node.id]! }
        : node,
    ),
  };
  return { type: "load", design: withRates, seed };
}
