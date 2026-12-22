import { expect, it } from "vitest";
import { createStream } from "./random";
import { ReplicatedStore } from "./replicated-store";
import { Server, type SimRequest } from "./server";
import { Simulation } from "./simulation";
import { ms } from "./time";

it("brings a returned machine up to the latest write it missed, whatever order its lost work is dropped in", () => {
  const sim = new Simulation();
  const store = new ReplicatedStore(sim, 3, 2, { readConsistency: "one", writeConsistency: "quorum" });
  // The first machine takes 10 ms, except for the item that only keeps a core busy for a moment; the
  // other two take 1 ms, so writes are confirmed by them.
  let nextTime = ms(1);
  for (let i = 0; i < 3; i++) {
    const time = () => (i === 0 ? nextTime : ms(1));
    const config = { cores: 2, queueCapacity: 10, serviceTime: time };
    store.addMachine(
      new Server(sim, config, createStream(1, `machine-${i}`), (request, outcome) =>
        store.finished(request, outcome),
      ),
    );
  }
  let id = 0;
  const send = (atMs: number, item: number, write: boolean, takes = 10) =>
    sim.schedule(ms(atMs), () => {
      nextTime = ms(takes);
      const request: SimRequest = { id: id++, createdAt: sim.now, item, write, reply: () => {} };
      store.receive(request);
    });
  send(0, 1, true, 1);
  send(0, 0, true);
  // The core that did the short write now takes the second write of item 0, ahead of the first one's core.
  send(2, 0, true);
  sim.schedule(ms(5), () => store.setDown(true));
  sim.schedule(ms(20), () => store.setDown(false));
  for (const at of [100, 120, 140]) send(at, 0, false);
  sim.run(ms(200));

  expect(store.totals).toMatchObject({ completed: 6, reads: 3, staleReads: 0 });
});
