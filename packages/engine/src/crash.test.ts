import { describe, expect, it } from "vitest";
import { createStream } from "./random";
import { type Outcome, Server, type ServerConfig } from "./server";
import { Simulation } from "./simulation";
import { ms } from "./time";

function setup(config: Partial<ServerConfig> = {}) {
  const sim = new Simulation();
  const done: [id: number, outcome: Outcome, at: number][] = [];
  const server = new Server(
    sim,
    { cores: 1, queueCapacity: 10, serviceTime: () => ms(10), ...config },
    createStream(1, "server"),
    (request, outcome) => done.push([request.id, outcome, sim.now]),
  );
  return { sim, server, done };
}

describe("A server that crashes", () => {
  it("loses every request inside it at the moment it goes down", () => {
    const { sim, server, done } = setup();
    for (let id = 0; id < 3; id++) server.receive({ id, createdAt: 0 });
    sim.schedule(ms(15), () => server.setDown(true));
    sim.run(ms(100));
    // Request 0 was answered at 10 ms; 1 was on the core and 2 was waiting when it crashed at 15 ms.
    expect(done).toEqual([
      [0, "ok", ms(10)],
      [1, "rejected", ms(15)],
      [2, "rejected", ms(15)],
    ]);
    expect(server.stats.lost).toBe(2);
    expect(server.inService).toBe(0);
    expect(server.queueLength).toBe(0);
  });

  it("refuses requests while it is down and serves them again once it is back", () => {
    const { sim, server, done } = setup();
    server.setDown(true);
    expect(server.isDown).toBe(true);
    server.receive({ id: 0, createdAt: 0 });
    sim.schedule(ms(5), () => server.setDown(false));
    sim.schedule(ms(6), () => server.receive({ id: 1, createdAt: ms(6) }));
    sim.run(ms(100));
    expect(done).toEqual([
      [0, "rejected", 0],
      [1, "ok", ms(16)],
    ]);
    expect(server.stats.lost).toBe(1);
    expect(server.stats.completed).toBe(1);
  });

  it("fails requests waiting for a called node, and ignores that node's answer when it comes", () => {
    const replies: ((outcome: Outcome) => void)[] = [];
    const { sim, server, done } = setup({ call: (_request, reply) => replies.push(reply) });
    server.receive({ id: 0, createdAt: 0 });
    sim.schedule(ms(20), () => server.setDown(true));
    sim.schedule(ms(30), () => server.setDown(false));
    sim.schedule(ms(40), () => replies[0]!("ok"));
    sim.run(ms(100));
    expect(done).toEqual([[0, "rejected", ms(20)]]);
    expect(server.waitingOnCalls).toBe(0);
    expect(server.stats.completed).toBe(0);
  });

  it("does not let work that was running before the crash finish after it comes back", () => {
    const { sim, server, done } = setup({ cores: 1 });
    server.receive({ id: 0, createdAt: 0 });
    sim.schedule(ms(2), () => server.setDown(true));
    sim.schedule(ms(3), () => server.setDown(false));
    sim.schedule(ms(4), () => server.receive({ id: 1, createdAt: ms(4) }));
    sim.run(ms(100));
    // The old request's finish at 10 ms must neither answer it again nor free the new request's core.
    expect(done).toEqual([
      [0, "rejected", ms(2)],
      [1, "ok", ms(14)],
    ]);
  });

  it("counts no busy cores while down", () => {
    const { sim, server } = setup({ cores: 2 });
    server.receive({ id: 0, createdAt: 0 });
    server.receive({ id: 1, createdAt: 0 });
    sim.schedule(ms(5), () => server.setDown(true));
    sim.run(ms(10));
    // Both cores busy for 5 ms of 10.
    expect(server.stats.utilization).toBeCloseTo(0.5, 9);
  });
});
