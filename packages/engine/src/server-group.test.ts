import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { createStream } from "./random";
import { runDesign } from "./run-design";
import { Server } from "./server";
import { ServerGroup } from "./server-group";
import { Simulation } from "./simulation";
import { ms, seconds } from "./time";

/**
 * Clients sending to a group of servers that each finish 400 requests a second (4 cores, 10 ms each),
 * aiming to be half busy.
 */
function group(settings: Record<string, unknown> = {}, rate = 360): Design {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: rate, writeShare: 0 },
      {
        id: "web",
        type: "server_group",
        cores: 4,
        queueCapacity: 100,
        serviceTime: { kind: "constant", ms: 10 },
        minServers: 2,
        maxServers: 10,
        targetUtilization: 0.5,
        bootSeconds: 30,
        ...settings,
      },
    ],
    edges: [{ from: "users", to: "web" }],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const servers = (live: LiveRun) => {
  const web = live.metrics(1).nodes.find((node) => node.id === "web")!;
  return [web.serversRunning, web.serversStarting];
};

describe("A server group", () => {
  it("keeps its fewest servers while they are no busier than the target", () => {
    const live = new LiveRun(group(), { seed: 1 });
    live.advance(seconds(60));
    expect(servers(live)).toEqual([2, 0]);
    // 360 a second for 10 ms each keep 3.6 of the 8 cores busy.
    expect(live.metrics(10).nodes.find((node) => node.id === "web")!.utilization).toBeCloseTo(0.45, 1);
    expect(live.metrics(10).errorRate).toBe(0);
  });

  it("starts servers when busier than the target, which take requests only once started", () => {
    const live = new LiveRun(group(), { seed: 1 });
    live.advance(seconds(50));
    live.setRequestsPerSecond("users", 1100);
    // The check at 60 s finds 2 servers fully busy: twice the target, so it starts 2 more.
    live.advance(seconds(11));
    expect(servers(live)).toEqual([2, 2]);
    // They take requests 30 s later, at 90 s.
    live.advance(seconds(28));
    expect(servers(live)).toEqual([2, 2]);
    live.advance(seconds(2));
    expect(servers(live)).toEqual([4, 0]);
    // Then 1,100 a second keep 11 cores busy, which need 6 servers to be at most half busy; the next check starts 2 more.
    live.advance(seconds(60));
    expect(servers(live)).toEqual([6, 0]);
    live.advance(seconds(30));
    expect(live.metrics(10).errorRate).toBe(0);
  });

  it("stops one server per check when it has more than it needs, after each finishes its requests", () => {
    const live = new LiveRun(group({ minServers: 6 }), { seed: 1 });
    live.advance(seconds(5));
    live.retune(group({ minServers: 2 }));
    live.advance(seconds(10));
    expect(servers(live)).toEqual([5, 0]);
    live.advance(seconds(30));
    expect(servers(live)).toEqual([2, 0]);
    expect(live.metrics(10).errorRate).toBe(0);
  });

  it("counts the time before a change of cores at the cores it had then", () => {
    const sim = new Simulation();
    const config = { cores: 4, queueCapacity: 10, serviceTime: () => ms(10) };
    const scaling = { minServers: 2, maxServers: 2, targetUtilization: 0.5, bootSeconds: 0 };
    const servers = new ServerGroup(
      sim,
      config,
      scaling,
      (c, i) => new Server(sim, c, createStream(1, `s${i}`), () => {}),
    );
    sim.run(seconds(5));
    servers.reconfigure({ cores: 1 }, scaling);
    // Two servers of 4 cores for 5 seconds.
    expect(servers.stats.capacityMicros).toBe(seconds(40));
  });

  it("never goes above its most servers", () => {
    const live = new LiveRun(group({ maxServers: 3, bootSeconds: 0 }, 2000), { seed: 1 });
    live.advance(seconds(120));
    expect(servers(live)).toEqual([3, 0]);
  });

  it("reports the servers it ran on average and at most, and its requests, in a finished run", () => {
    const traffic = [{ atSeconds: 30, requestsPerSecond: 1100, rampSeconds: 0 }];
    const result = runDesign(group(), { durationSeconds: 300, seed: 1, traffic });
    const web = result.nodes.find((node) => node.id === "web")!;
    expect(web.servers).toMatchObject({ most: 6 });
    expect(web.servers!.average).toBeGreaterThan(4);
    expect(web.servers!.average).toBeLessThan(6);
    // Two servers were overloaded until the first new ones started.
    expect(web.rejected).toBeGreaterThan(0);
    expect(web.completed! + web.rejected!).toBeCloseTo(
      result.requests.completed + result.requests.rejected,
      -2,
    );
    // Results are the same every time.
    expect(runDesign(group(), { durationSeconds: 300, seed: 1, traffic })).toEqual(result);
  });
});
