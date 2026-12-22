/**
 * A small real web service, to compare the engine with (see compare.ts). Runs as a process of its own.
 *
 * As a server: takes HTTP requests, keeps at most `queueCapacity` waiting and answers 503 beyond that. Each
 * "core" is a thread that keeps a processor busy for as long as the request takes, one request at a time.
 * As a balancer: passes each request to one of its targets and its answer back.
 */
import { Agent, createServer, request, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { performance } from "node:perf_hooks";
import { isMainThread, parentPort, Worker } from "node:worker_threads";

export type Role =
  | { kind: "server"; cores: number; queueCapacity: number; medianMs: number; p99Ms: number }
  | { kind: "balancer"; algorithm: "round_robin" | "least_connections"; ports: number[] };

/** How many standard deviations above the median the 99th percentile of a normal distribution lies. */
const Z99 = 2.3263;

/** A service time from the lognormal distribution with this median and 99th percentile. */
function serviceMs(medianMs: number, p99Ms: number): number {
  const normal = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  return medianMs * Math.exp((Math.log(p99Ms / medianMs) / Z99) * normal);
}

function serve(role: Extract<Role, { kind: "server" }>) {
  const waiting: ServerResponse[] = [];
  const idle: Worker[] = [];
  const start = (core: Worker, response: ServerResponse) => {
    core.once("message", () => {
      response.end();
      const next = waiting.shift();
      if (next) start(core, next);
      else idle.push(core);
    });
    core.postMessage(serviceMs(role.medianMs, role.p99Ms));
  };
  for (let i = 0; i < role.cores; i++) idle.push(new Worker(new URL(import.meta.url)));
  return createServer((_request, response) => {
    const core = idle.pop();
    if (core) start(core, response);
    else if (waiting.length < role.queueCapacity) waiting.push(response);
    else response.writeHead(503).end();
  });
}

function balance(role: Extract<Role, { kind: "balancer" }>) {
  const agent = new Agent({ keepAlive: true });
  const targets = role.ports.map((port) => ({ port, open: 0 }));
  let turn = 0;
  return createServer((_request, response) => {
    // From the next in turn, so that targets with equally few open requests share them.
    const inTurn = targets.map((_, i) => targets[(turn + i) % targets.length]!);
    turn++;
    const target =
      role.algorithm === "round_robin" ? inTurn[0]! : inTurn.reduce((a, b) => (b.open < a.open ? b : a));
    target.open++;
    const done = (status: number) => {
      target.open--;
      response.writeHead(status).end();
    };
    request({ port: target.port, agent }, (answer) => {
      answer.resume();
      answer.on("end", () => done(answer.statusCode ?? 502));
    })
      .on("error", () => done(502))
      .end();
  });
}

if (!isMainThread) {
  parentPort?.on("message", (ms: number) => {
    const until = performance.now() + ms;
    while (performance.now() < until);
    parentPort?.postMessage(null);
  });
} else if (process.send) {
  process.once("message", (role: Role) => {
    const server = role.kind === "server" ? serve(role) : balance(role);
    server.listen(0, "127.0.0.1", () => process.send?.((server.address() as AddressInfo).port));
  });
  // Ends with the process that started it.
  process.once("disconnect", () => process.exit());
}
