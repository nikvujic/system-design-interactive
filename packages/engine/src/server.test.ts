import { describe, expect, it } from "vitest";
import { Histogram } from "./histogram";
import { createStream } from "./random";
import { type Outcome, Server, type ServerConfig, type SimRequest } from "./server";
import { Simulation } from "./simulation";
import { startPoissonSource } from "./source";
import { ms, seconds } from "./time";

/** Sends `count` requests at time 0 to a server and records each latency in completion order. */
function burst(config: ServerConfig, count: number) {
  const sim = new Simulation();
  const latencies: number[] = [];
  const outcomes: Outcome[] = [];
  const server = new Server(sim, config, createStream(1, "server"), (req, outcome) => {
    outcomes.push(outcome);
    if (outcome === "ok") latencies.push(sim.now - req.createdAt);
  });
  for (let id = 0; id < count; id++) server.receive({ id, createdAt: 0 });
  sim.run(seconds(10));
  return { latencies, outcomes };
}

const constant5ms = () => ms(5);

describe("Server", () => {
  it("processes a single request in its service time", () => {
    expect(burst({ cores: 1, queueCapacity: 10, serviceTime: constant5ms }, 1).latencies).toEqual([ms(5)]);
  });

  it("queues requests while its only core is busy", () => {
    expect(burst({ cores: 1, queueCapacity: 10, serviceTime: constant5ms }, 3).latencies).toEqual([
      ms(5),
      ms(10),
      ms(15),
    ]);
  });

  it("works on as many requests at once as it has cores", () => {
    expect(burst({ cores: 2, queueCapacity: 10, serviceTime: constant5ms }, 3).latencies).toEqual([
      ms(5),
      ms(5),
      ms(10),
    ]);
  });

  it("rejects requests when the queue is full", () => {
    const { outcomes } = burst({ cores: 1, queueCapacity: 1, serviceTime: constant5ms }, 3);
    expect(outcomes.filter((o) => o === "rejected")).toHaveLength(1);
    expect(outcomes.filter((o) => o === "ok")).toHaveLength(2);
  });

  it("never refuses background work, nor counts it as served or against the queue", () => {
    const sim = new Simulation();
    const done: [id: number, outcome: Outcome][] = [];
    const server = new Server(
      sim,
      { cores: 1, queueCapacity: 1, serviceTime: constant5ms },
      createStream(1, "server"),
      (request, outcome) => done.push([request.id, outcome]),
    );
    for (let id = 0; id < 3; id++) server.receive({ id, createdAt: 0, background: true });
    server.receive({ id: 3, createdAt: 0 }); // waits: background work does not fill the queue
    server.receive({ id: 4, createdAt: 0 }); // refused: the queue holds one request
    expect(server.queueLength).toBe(1);
    sim.run(seconds(1));
    expect(done).toEqual([
      [4, "rejected"],
      [0, "ok"],
      [1, "ok"],
      [2, "ok"],
      [3, "ok"],
    ]);
    expect(server.stats).toMatchObject({ completed: 1, rejected: 1 });
    // Four requests were processed, 5 ms each; the refused one took no time.
    expect(server.stats.busyCoreMicros).toBe(ms(20));
  });

  it("frees its core while waiting for a call, and answers when the call does", () => {
    const sim = new Simulation();
    const finished: [id: number, outcome: Outcome, at: number][] = [];
    const server = new Server(
      sim,
      {
        cores: 1,
        queueCapacity: 10,
        serviceTime: constant5ms,
        // The called node takes 20 ms, and refuses request 1.
        call: (request, reply) => sim.schedule(ms(20), () => reply(request.id === 1 ? "rejected" : "ok")),
      },
      createStream(1, "server"),
      (request, outcome) => finished.push([request.id, outcome, sim.now]),
    );
    for (let id = 0; id < 2; id++) server.receive({ id, createdAt: 0 });

    sim.run(ms(12));
    expect([server.inService, server.waitingOnCalls]).toEqual([0, 2]);
    sim.run(ms(100));
    // Request 1 started at 5 ms, when request 0 left the core, not at 25 ms, when it was answered.
    expect(finished).toEqual([
      [0, "ok", ms(25)],
      [1, "rejected", ms(30)],
    ]);
    expect(server.stats).toMatchObject({ completed: 1, failed: 1, rejected: 0 });
    // 25 ms + 30 ms spent inside, over 100 ms.
    expect(server.stats.averageInFlight).toBeCloseTo(0.55);
  });
});

/** Poisson traffic into one server with exponential service times; returns latencies. */
function runMM1(seed: number, arrivalsPerSecond: number, servicePerSecond: number) {
  const sim = new Simulation();
  const latencies: number[] = [];
  const meanService = seconds(1) / servicePerSecond;
  const server = new Server(
    sim,
    {
      cores: 1,
      queueCapacity: Number.POSITIVE_INFINITY,
      serviceTime: (rng) => Math.round(rng.exponential(meanService)),
    },
    createStream(seed, "server"),
    (req: SimRequest) => latencies.push(sim.now - req.createdAt),
  );
  startPoissonSource(sim, createStream(seed, "clients"), arrivalsPerSecond, (req) => server.receive(req));
  sim.run(seconds(200));
  return { latencies, events: sim.eventsProcessed };
}

describe("Server against queueing theory (M/M/1)", () => {
  it("matches the predicted mean latency at 50% utilization", () => {
    // Theory: mean time in system W = 1 / (mu - lambda) = 1 / (1000 - 500) s = 2 ms.
    const { latencies } = runMM1(1, 500, 1000);
    const mean = latencies.reduce((sum, v) => sum + v, 0) / latencies.length;

    expect(latencies.length).toBeGreaterThan(90_000);
    expect(mean).toBeGreaterThan(ms(2) * 0.97);
    expect(mean).toBeLessThan(ms(2) * 1.03);
  });

  it("matches the predicted p99 latency at 50% utilization", () => {
    // Theory: in M/M/1, time in system is exponential with rate (mu - lambda),
    // so p99 = ln(100) / (mu - lambda) = 4.605 * 2 ms = 9.21 ms.
    const { latencies } = runMM1(2, 500, 1000);
    const histogram = new Histogram();
    for (const latency of latencies) histogram.record(latency);
    const p99 = histogram.percentile(99)!;

    expect(p99).toBeGreaterThan(ms(9.21) * 0.95);
    expect(p99).toBeLessThan(ms(9.21) * 1.05);
  });

  it("produces identical results for the same seed", () => {
    expect(runMM1(7, 500, 1000)).toEqual(runMM1(7, 500, 1000));
  });
});
