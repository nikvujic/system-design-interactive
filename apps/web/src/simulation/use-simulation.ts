import type { LiveMetrics } from "@sdi/engine";
import type { Design } from "@sdi/schema";
import { useEffect, useRef, useState } from "react";
import { LiveStore } from "../canvas/live-store";
import { MetricsHistory } from "../charts/metrics-history";
import type { FromWorker, ToWorker } from "./protocol";

export interface SimulationState {
  metrics: LiveMetrics | undefined;
  playing: boolean;
  error: string | undefined;
  /** Counts runs (restarts and design changes), so controls with their own state can reset with them. */
  runNumber: number;
  /** The latest metrics for the canvas, which subscribes per node and connection. */
  live: LiveStore;
  /** The current run's metrics over time, for the charts. */
  history: MetricsHistory;
  play(): void;
  pause(): void;
  /** Starts the design again from time 0, paused, at normal speed with its original traffic. */
  restart(): void;
  setSpeed(speed: number): void;
  setRequestsPerSecond(nodeId: string, requestsPerSecond: number): void;
}

/**
 * Runs `design` in a Web Worker and returns its latest metrics, which update about once a
 * second while playing. A new design starts a new run, paused. With no design (one that cannot
 * run), there is no worker and no metrics.
 */
export function useSimulation(design: Design | undefined, seed = 1): SimulationState {
  const worker = useRef<Worker | undefined>(undefined);
  const [metrics, setMetrics] = useState<LiveMetrics>();
  const [playing, setPlaying] = useState(false);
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
    if (!design) return;
    const instance = new Worker(new URL("./simulation.worker.ts", import.meta.url), { type: "module" });
    instance.onmessage = (event: MessageEvent<FromWorker>) => {
      const message = event.data;
      if (message.type === "metrics") {
        setMetrics(message.metrics);
        setPlaying(message.playing);
        live.set(message.metrics, message.playing);
        history.add(message.metrics);
      } else {
        setError(message.message);
      }
    };
    const load: ToWorker = { type: "load", design, seed };
    instance.postMessage(load);
    worker.current = instance;
    return () => {
      instance.terminate();
      worker.current = undefined;
    };
  }, [design, seed, live, history]);

  const send = (message: ToWorker) => worker.current?.postMessage(message);
  return {
    metrics,
    playing,
    error,
    runNumber,
    live,
    history,
    play: () => send({ type: "play" }),
    pause: () => send({ type: "pause" }),
    restart: () => {
      setError(undefined);
      setRunNumber((n) => n + 1);
      history.clear();
      if (design) send({ type: "load", design, seed });
    },
    setSpeed: (speed) => send({ type: "setSpeed", speed }),
    setRequestsPerSecond: (nodeId, requestsPerSecond) =>
      send({ type: "setRequestsPerSecond", nodeId, requestsPerSecond }),
  };
}
