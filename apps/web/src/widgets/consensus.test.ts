import { describe, expect, it } from "vitest";
import { type Cluster, copy, dropped, elect, newCluster, toggle, write } from "./consensus";

const stop = (cluster: Cluster, ...machines: number[]) => machines.reduce(toggle, cluster);

describe("a cluster that agrees on one log", () => {
  it("confirms a write once a majority has it", () => {
    const written = write(newCluster());
    expect(written.confirmed).toEqual([]);
    expect(copy(written).confirmed).toEqual(["A"]);
    // Two of five may be down; with three down the leader has only one other machine to copy to.
    expect(copy(stop(written, 3, 4)).confirmed).toEqual(["A"]);
    expect(copy(stop(written, 2, 3, 4)).confirmed).toEqual([]);
  });

  it("elects a leader that has every confirmed write, and none without a majority", () => {
    const confirmed = copy(stop(write(newCluster()), 1, 2));
    // Machines 2 and 3 missed the write and are back when the leader stops.
    const elected = elect(stop(confirmed, 1, 2, 0));
    expect(elected.leader).toBe(3);
    expect(elected.machines[3]!.log).toEqual(["A"]);
    expect(elect(stop(newCluster(), 0, 1, 2)).leader).toBeUndefined();
  });

  it("drops a write only the old leader had, and replaces it when that machine returns", () => {
    const lost = elect(stop(write(copy(write(newCluster()))), 0));
    expect(dropped(lost)).toEqual(["B"]);
    const after = copy(toggle(write(lost), 0));
    expect(after.machines[0]!.log).toEqual(["A", "C"]);
    expect(after.confirmed).toEqual(["A", "C"]);
  });

  it("never loses or reorders a confirmed write, whatever happens in between", () => {
    // Every sequence of seven actions: write, copy, elect, and stopping or starting machines 1 to 3.
    const actions = [
      write,
      copy,
      elect,
      ...[0, 1, 2].map((machine) => (cluster: Cluster) => toggle(cluster, machine)),
    ];
    let broken = 0;
    const walk = (cluster: Cluster, left: number) => {
      if (left === 0) return;
      for (const act of actions) {
        const next = act(cluster);
        if (next === cluster) continue;
        if (cluster.confirmed.some((value, i) => next.confirmed[i] !== value)) broken++;
        if (next.leader !== undefined) {
          const { log } = next.machines[next.leader]!;
          if (next.confirmed.some((value, i) => log[i] !== value)) broken++;
        }
        walk(next, left - 1);
      }
    };
    // Also with one machine down from the start, so that majorities are easier to lose.
    walk(newCluster(), 7);
    walk(stop(newCluster(), 4), 6);
    expect(broken).toBe(0);
  });
});
