// @vitest-environment jsdom
import type { LiveMetrics, LiveNodeMetrics } from "@sdi/engine";
import type { Node } from "@sdi/schema";
import { cleanup, render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import type { ComponentType } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { startingNode } from "../design/design-store";
import { NODE_KIND } from "../design/node-kinds";
import { LiveStore, LiveStoreContext } from "./live-store";
import { nodeTypes } from "./nodes";

afterEach(cleanup);

/** Draws the card of `node` as the canvas does, with these live numbers for it. */
function card(node: Node, live?: Partial<LiveNodeMetrics>) {
  const store = new LiveStore();
  if (live) {
    store.set(
      { nodes: [{ id: node.id, type: node.type, ...live }], edges: [] } as unknown as LiveMetrics,
      true,
    );
  }
  const Card = nodeTypes[node.type] as unknown as ComponentType<Record<string, unknown>>;
  return render(
    <ReactFlowProvider>
      <LiveStoreContext value={store}>
        <Card id={node.id} data={{ node, place: "none" }} type={node.type} selected={false} />
      </LiveStoreContext>
    </ReactFlowProvider>,
  );
}

describe("component cards", () => {
  it.each(Object.keys(NODE_KIND) as Node["type"][])("draws a %s, before a run and during one", (kind) => {
    const node = startingNode(kind, `${kind}-1`);
    card(node).unmount();
    card(node, { completedPerSecond: 10, rejectedPerSecond: 0, utilization: 0.5 });
    expect(screen.getByText(`${kind}-1`)).toBeDefined();
  });

  it("shows a function's instances and cold starts, and when it throttles", () => {
    card(startingNode("function", "fn"), {
      instancesBusy: 3,
      instancesWarm: 12,
      coldStartsPerSecond: 2,
      rejectedPerSecond: 40,
      completedPerSecond: 100,
    });
    expect(screen.getByText("3 busy · 12 warm")).toBeDefined();
    expect(screen.getByText("40/s throttled")).toBeDefined();
  });

  it("shows a NoSQL database's machines, which one is down, and its stale reads", () => {
    card(startingNode("nosql_database", "carts"), {
      shardUtilization: [0, 0.4, 0.5],
      utilization: 0.5,
      completedPerSecond: 900,
      lostPerSecond: 30,
      staleReadShare: 0.021,
      down: true,
    });
    expect(screen.getByText("Machine down")).toBeDefined();
    expect(screen.getByTitle("Machine 1: down")).toBeDefined();
    expect(screen.getByTitle("Machine 3: 50% busy")).toBeDefined();
    expect(screen.getByText("30/s failed")).toBeDefined();
    expect(screen.getByText("2.1% stale")).toBeDefined();
    expect(screen.getByText("R 2 · W 2 of 3")).toBeDefined();
  });

  it("shows a search index's shards, and what is waiting once it is over a second behind", () => {
    const node = startingNode("search_index", "search");
    card(node, { shardUtilization: [0.4, 0.5], completedPerSecond: 90, searchLagMs: 12 }).unmount();
    card(node, {
      shardUtilization: [0.4, 1],
      completedPerSecond: 90,
      searchLagMs: 2500,
      changesBehind: 1480,
    });
    expect(screen.getByTitle("Shard 2: 100% busy")).toBeDefined();
    expect(screen.getByText("90/s searches")).toBeDefined();
    expect(screen.getByText("2.5 s behind")).toBeDefined();
    expect(screen.getByText("1.5k waiting")).toBeDefined();
  });

  it("shows how late a worker's window counts come out, and the late events they miss", () => {
    const worker = { ...startingNode("worker", "counter"), windowSeconds: 60 } as Node;
    card(worker).unmount();
    card(worker, { completedPerSecond: 90, resultDelayMs: 5100, lateDroppedShare: 0.021 });
    expect(screen.getByText(/2 cores · 1 min windows/)).toBeDefined();
    expect(screen.getByText("count 5.1 s after window")).toBeDefined();
    expect(screen.getByText("2.1% dropped")).toBeDefined();
  });

  it("shows a stream's unread events per partition and how far it is behind", () => {
    card(
      { id: "events", type: "stream", partitions: 3 },
      {
        partitionLag: [1500, 0, 2],
        queueLength: 1502,
        oldestJobAgeMs: 4000,
        completedPerSecond: 300,
      },
    );
    expect(screen.getByText("1.5k")).toBeDefined();
    expect(screen.getByText(/1.5k unread/)).toBeDefined();
  });

  it("shows a crashed server as crashed", () => {
    card(startingNode("server", "api-1"), { down: true, lostPerSecond: 20 });
    expect(screen.getByText(/crashed/)).toBeDefined();
  });
});
