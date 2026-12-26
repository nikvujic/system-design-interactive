// @vitest-environment jsdom
import type { LiveMetrics } from "@sdi/engine";
import type { Design, Node } from "@sdi/schema";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveStore, LiveStoreContext } from "../canvas/live-store";
import { startingNode } from "./design-store";
import { SidePanel } from "./SidePanel";

afterEach(cleanup);

const server = (id: string, zone: "none" | "a" | "b", location = "none") =>
  ({ ...startingNode("server", id), zone, location }) as Node;

describe("SidePanel zone outage", () => {
  const design: Design = {
    schemaVersion: 2,
    nodes: [
      server("api-1", "a"),
      server("api-2", "a"),
      server("api-3", "b"),
      server("api-4", "none"),
      server("eu-1", "a", "europe"),
    ],
    edges: [],
    annotations: [],
    links: [],
  } as unknown as Design;
  /** Live numbers for every node of `shown`, with the servers in `down` crashed. */
  const live = (shown: Design = design, down: string[] = []) => {
    const store = new LiveStore();
    const nodes = shown.nodes.map((n) => ({ id: n.id, type: n.type, down: down.includes(n.id) }));
    store.set({ nodes, edges: [] } as unknown as LiveMetrics, true);
    return store;
  };

  it("crashes every server in the selected server's zone of its region, those whose zone was not chosen in zone a", () => {
    const onOutage = vi.fn<(id: string, down: boolean) => void>();
    render(
      <LiveStoreContext value={live()}>
        <SidePanel
          design={design}
          selected={design.nodes[0]}
          collapsed={false}
          onCollapse={() => {}}
          onChange={() => {}}
          onDelete={() => {}}
          onDeleteEdge={() => {}}
          onOutage={onOutage}
        />
      </LiveStoreContext>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Take zone a down" }));
    expect(onOutage.mock.calls).toEqual([
      ["api-1", true],
      ["api-2", true],
      ["api-4", true],
    ]);
  });

  it("tells regions apart by the place a server takes from its load balancer", () => {
    const lb = (id: string, location: string) => ({ ...startingNode("load_balancer", id), location }) as Node;
    const regions: Design = {
      ...design,
      nodes: [lb("lb-na", "north_america"), lb("lb-eu", "europe"), server("na-1", "a"), server("eu-1", "a")],
      edges: [
        { from: "lb-na", to: "na-1" },
        { from: "lb-eu", to: "eu-1" },
      ],
    };
    const onOutage = vi.fn<(id: string, down: boolean) => void>();
    render(
      <LiveStoreContext value={live(regions)}>
        <SidePanel
          design={regions}
          selected={regions.nodes[2]}
          collapsed={false}
          onCollapse={() => {}}
          onChange={() => {}}
          onDelete={() => {}}
          onDeleteEdge={() => {}}
          onOutage={onOutage}
        />
      </LiveStoreContext>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Take zone a down" }));
    expect(onOutage.mock.calls).toEqual([["na-1", true]]);
  });

  it("offers to bring the zone back only when every server in it is down", () => {
    const panel = (down: string[]) => (
      <LiveStoreContext value={live(design, down)}>
        <SidePanel
          design={design}
          selected={design.nodes[0]}
          collapsed={false}
          onCollapse={() => {}}
          onChange={() => {}}
          onDelete={() => {}}
          onDeleteEdge={() => {}}
          onOutage={() => {}}
        />
      </LiveStoreContext>
    );
    const { rerender } = render(panel(["api-1"]));
    expect(screen.getByRole("button", { name: "Take zone a down" })).toBeDefined();
    rerender(panel(["api-1", "api-2", "api-4"]));
    expect(screen.getByRole("button", { name: "Bring zone a back" })).toBeDefined();
  });

  it("waits until the running simulation has every server in the zone", () => {
    const store = new LiveStore();
    // api-1, just added, is not in the run yet: an outage sent for it would name a server the run lacks.
    store.set(
      { nodes: [{ id: "api-2", type: "server", down: true }], edges: [] } as unknown as LiveMetrics,
      true,
    );
    render(
      <LiveStoreContext value={store}>
        <SidePanel
          design={design}
          selected={design.nodes[0]}
          collapsed={false}
          onCollapse={() => {}}
          onChange={() => {}}
          onDelete={() => {}}
          onDeleteEdge={() => {}}
          onOutage={() => {}}
        />
      </LiveStoreContext>,
    );
    const button = screen.getByRole("button", { name: "Take zone a down" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it("is not offered for a server outside any zone", () => {
    render(
      <LiveStoreContext value={live()}>
        <SidePanel
          design={design}
          selected={design.nodes[3]}
          collapsed={false}
          onCollapse={() => {}}
          onChange={() => {}}
          onDelete={() => {}}
          onDeleteEdge={() => {}}
          onOutage={() => {}}
        />
      </LiveStoreContext>,
    );
    expect(screen.queryByRole("button", { name: /Take zone/ })).toBeNull();
  });
});

describe("SidePanel cost of traffic", () => {
  const users = startingNode("clients", "users");
  const design = {
    schemaVersion: 2,
    nodes: [users, server("api", "none")],
    edges: [{ from: "users", to: "api" }],
    annotations: [],
    links: [],
  } as unknown as Design;
  const show = (metrics: Partial<LiveMetrics> | undefined, selected?: Node, shown: Design = design) => {
    const store = new LiveStore();
    store.set(metrics as LiveMetrics | undefined, true);
    render(
      <LiveStoreContext value={store}>
        <SidePanel
          design={shown}
          selected={selected}
          collapsed={false}
          onCollapse={() => {}}
          onChange={() => {}}
          onDelete={() => {}}
          onDeleteEdge={() => {}}
        />
      </LiveStoreContext>,
    );
  };
  const traffic = {
    nodes: [],
    edges: [{ from: "users", to: "api", requestsPerSecond: 1000, rejectedPerSecond: 0 }],
  };

  it("estimates what the running traffic adds, for the size of answers that is chosen", () => {
    show(traffic);
    // 52,560 GB a month of 20 KB answers cost $4,479, and 5,256 GB of 2 KB answers $473.
    expect(screen.getByText("about $4,500/month")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Average answer"), { target: { value: "2" } });
    expect(screen.getByText("about $470/month")).toBeTruthy();
  });

  it("prices a function by what the run uses, in the total as well", () => {
    const fn = { ...startingNode("function", "fn"), maxConcurrency: 100, alwaysWarm: 0 } as Node;
    const metrics = {
      nodes: [{ id: "fn", type: "function", completedPerSecond: 100, utilization: 0.01, instancesBusy: 1 }],
      edges: [],
    } as unknown as LiveMetrics;
    show(metrics, undefined, { ...design, nodes: [users, fn], edges: [{ from: "users", to: "fn" }] });
    // 262.8 million requests a month at $0.20 a million, and one instance busy all month for $43.80.
    expect(screen.getAllByText("$96.36/month")).toHaveLength(2);
  });

  it("asks for a run while there is no traffic", () => {
    show(undefined);
    expect(screen.getByText(/Run the simulation to see/)).toBeTruthy();
  });

  it("names products for a selected component, and none for the users", () => {
    show(traffic, design.nodes[1]);
    expect(screen.getByText(/^EC2/)).toBeTruthy();
    cleanup();
    show(traffic, design.nodes[0]);
    expect(screen.queryByText("In practice")).toBeNull();
  });
});
