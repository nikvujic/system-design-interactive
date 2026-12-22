/**
 * Compares the engine with a real web service on this machine, for the same design and traffic.
 *
 * Run with `pnpm --filter @sdi/engine compare`; it takes about a minute and wants an otherwise idle machine
 * with eight processors or more. The engine is given only what a designer would know: cores, queue size,
 * typical and slow service times, and the traffic. Nothing is fitted to the measurements. One run of either is
 * a sample, so the engine runs with many seeds and the table shows the range of its results.
 */
import { type ChildProcess, fork } from "node:child_process";
import { Agent, request } from "node:http";
import { performance } from "node:perf_hooks";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseDesign, type TrafficEvent } from "@sdi/schema";
import { runDesign } from "../src/index";
import type { Role } from "./real-server";

interface ServerSpec {
  cores: number;
  queueCapacity: number;
}

interface Comparison {
  name: string;
  requestsPerSecond: number;
  servers: ServerSpec[];
  /** With more than one server. */
  algorithm?: "round_robin" | "least_connections";
  /** Several times the traffic between these seconds. */
  spike?: { from: number; to: number; times: number };
  clients?: { timeoutMs: number; retries: number; retryDelayMs: number };
  durationSeconds: number;
  /** Requests first sent after this are measured. */
  measureFrom: number;
}

interface Measured {
  p50: number;
  p99: number;
  /** Percent of finished requests that failed. */
  errors: number;
}

const MEDIAN_MS = 5;
const P99_MS = 20;
/** The mean of that lognormal distribution: exp(σ²/2) times the median, with σ = ln(p99 / median) / 2.3263. */
const MEAN_MS = MEDIAN_MS * Math.exp((Math.log(P99_MS / MEDIAN_MS) / 2.3263) ** 2 / 2);
/** Requests per second that keep `cores` busy for this share of the time. */
const rate = (cores: number, busy: number) => Math.round((busy * cores * 1000) / MEAN_MS);

const two = { cores: 2, queueCapacity: 1000 };
const steady = { durationSeconds: 20, measureFrom: 2 };
const storm = {
  requestsPerSecond: rate(2, 0.7),
  spike: { from: 3, to: 6, times: 4 },
  clients: { timeoutMs: 250, retries: 3, retryDelayMs: 50 },
  // Well after the spike: whether the service has recovered.
  durationSeconds: 20,
  measureFrom: 12,
};

/** Groups that run side by side; those in one group run one after the other. */
const LANES: Comparison[][] = [
  [
    { name: "one server, 30% busy", requestsPerSecond: rate(2, 0.3), servers: [two], ...steady },
    { name: "one server, 60% busy", requestsPerSecond: rate(2, 0.6), servers: [two], ...steady },
    { name: "one server, 80% busy", requestsPerSecond: rate(2, 0.8), servers: [two], ...steady },
  ],
  [
    { name: "one server, 90% busy", requestsPerSecond: rate(2, 0.9), servers: [two], ...steady },
    {
      name: "a third too much traffic, queue of 50",
      requestsPerSecond: rate(2, 1.33),
      servers: [{ cores: 2, queueCapacity: 50 }],
      ...steady,
    },
    { name: "after a spike, clients retry, queue of 1,000", servers: [two], ...storm },
  ],
  [
    ...(["round_robin", "least_connections"] as const).map((algorithm) => ({
      name: `3 cores and 1 core, ${algorithm.replace("_", " ")}`,
      requestsPerSecond: rate(4, 0.6),
      servers: [
        { cores: 3, queueCapacity: 100 },
        { cores: 1, queueCapacity: 100 },
      ],
      algorithm,
      ...steady,
    })),
    {
      name: "after a spike, clients retry, queue of 20",
      servers: [{ cores: 2, queueCapacity: 20 }],
      ...storm,
    },
  ],
];

const percentile = (sorted: number[], share: number) =>
  sorted[Math.floor(sorted.length * share)] ?? Number.NaN;

/** Starts a process of the real service; resolves with its port. */
async function start(role: Role, processes: ChildProcess[]): Promise<number> {
  const child = fork(fileURLToPath(new URL("./real-server.ts", import.meta.url)));
  processes.push(child);
  child.send(role);
  return new Promise((resolve, reject) => {
    child.once("message", (port) => resolve(port as number));
    child.once("exit", () => reject(new Error("The real service did not start")));
  });
}

/** Sends real requests at random moments, as many users do, and measures as the engine's clients do. */
async function measure(comparison: Comparison): Promise<Measured> {
  const processes: ChildProcess[] = [];
  const ports: number[] = [];
  for (const server of comparison.servers)
    ports.push(await start({ kind: "server", ...server, medianMs: MEDIAN_MS, p99Ms: P99_MS }, processes));
  const [first] = ports;
  const port = comparison.algorithm
    ? await start({ kind: "balancer", algorithm: comparison.algorithm, ports }, processes)
    : first!;
  await wait(500);

  const agent = new Agent({ keepAlive: true });
  const { timeoutMs = 0, retries = 0, retryDelayMs = 0 } = comparison.clients ?? {};
  const latencies: number[] = [];
  let failed = 0;
  let over = false;
  const begin = performance.now();
  const send = (sentAt: number, triesLeft: number) => {
    let settled = false;
    const settle = (ok: boolean) => {
      if (settled || over) return;
      settled = true;
      clearTimeout(timer);
      if (!ok && triesLeft > 0) setTimeout(send, retryDelayMs, sentAt, triesLeft - 1);
      else if (sentAt - begin >= comparison.measureFrom * 1000) {
        if (ok) latencies.push(performance.now() - sentAt);
        else failed++;
      }
    };
    const timer = timeoutMs > 0 ? setTimeout(settle, timeoutMs, false) : undefined;
    request({ port, agent }, (answer) => {
      answer.resume();
      answer.on("end", () => settle(answer.statusCode === 200));
    })
      .on("error", () => settle(false))
      .end();
  };

  const end = begin + comparison.durationSeconds * 1000;
  for (let next = begin; next < end; ) {
    while (next <= performance.now()) {
      send(performance.now(), retries);
      const second = (next - begin) / 1000;
      const { spike } = comparison;
      const times = spike && second >= spike.from && second < spike.to ? spike.times : 1;
      next += (-Math.log(1 - Math.random()) * 1000) / (comparison.requestsPerSecond * times);
    }
    await new Promise(setImmediate);
  }
  over = true;
  for (const child of processes) child.kill();
  agent.destroy();
  latencies.sort((a, b) => a - b);
  return {
    p50: percentile(latencies, 0.5),
    p99: percentile(latencies, 0.99),
    errors: (100 * failed) / (failed + latencies.length),
  };
}

/** The same service as a design, run by the engine once per seed. */
function predict(comparison: Comparison, seeds: number): Measured[] {
  const names = comparison.servers.map((_, i) => `server-${i + 1}`);
  const parsed = parseDesign({
    schemaVersion: 2,
    nodes: [
      {
        id: "users",
        type: "clients",
        requestsPerSecond: comparison.requestsPerSecond,
        writeShare: 0,
        ...comparison.clients,
      },
      ...(comparison.algorithm
        ? [{ id: "balancer", type: "load_balancer", algorithm: comparison.algorithm }]
        : []),
      ...comparison.servers.map((server, i) => ({
        id: names[i],
        type: "server",
        ...server,
        serviceTime: { kind: "lognormal", medianMs: MEDIAN_MS, p99Ms: P99_MS },
      })),
    ],
    edges: comparison.algorithm
      ? [{ from: "users", to: "balancer" }, ...names.map((to) => ({ from: "balancer", to }))]
      : [{ from: "users", to: names[0] }],
  });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const { spike, requestsPerSecond } = comparison;
  const traffic: TrafficEvent[] = spike
    ? [
        { atSeconds: spike.from, requestsPerSecond: requestsPerSecond * spike.times, rampSeconds: 0 },
        { atSeconds: spike.to, requestsPerSecond, rampSeconds: 0 },
      ]
    : [];
  return Array.from({ length: seeds }, (_, i) => {
    const result = runDesign(parsed.design, {
      durationSeconds: comparison.durationSeconds,
      warmupSeconds: comparison.measureFrom,
      seed: i + 1,
      traffic,
    });
    return {
      p50: result.latency?.p50Ms ?? Number.NaN,
      p99: result.latency?.p99Ms ?? Number.NaN,
      errors: result.errorRate * 100,
    };
  });
}

const SEEDS = 40;
/** The middle of the engine's results, and the range that holds all but the two lowest and two highest. */
function range(results: Measured[], of: keyof Measured, digits: number): string {
  const sorted = results
    .map((result) => result[of])
    .filter((value) => !Number.isNaN(value))
    .sort((a, b) => a - b);
  if (sorted.length < SEEDS / 2) return "none";
  const [low, middle, high] = [0.05, 0.5, 0.949].map((share) => percentile(sorted, share).toFixed(digits));
  return `${middle} (${low}–${high})`;
}

const measured = await Promise.all(
  LANES.map(async (lane) => {
    const results: { comparison: Comparison; real: Measured }[] = [];
    for (const comparison of lane) results.push({ comparison, real: await measure(comparison) });
    return results;
  }),
);
console.log("| Scenario | | p50 ms | p99 ms | Failed % |\n|---|---|---|---|---|");
for (const { comparison, real } of measured.flat()) {
  const engine = predict(comparison, SEEDS);
  const show = (value: number, digits: number) => (Number.isNaN(value) ? "none" : value.toFixed(digits));
  console.log(
    `| ${comparison.name}, ${comparison.requestsPerSecond}/s | real | ${show(real.p50, 1)} | ${show(real.p99, 0)} | ${show(real.errors, 1)} |`,
  );
  console.log(
    `| | engine | ${range(engine, "p50", 1)} | ${range(engine, "p99", 0)} | ${range(engine, "errors", 1)} |`,
  );
}
