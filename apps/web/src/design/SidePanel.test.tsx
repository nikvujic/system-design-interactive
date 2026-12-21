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
  const live = () => {
    const store = new LiveStore();
    store.set(
      { nodes: design.nodes.map((n) => ({ id: n.id, type: n.type })), edges: [] } as unknown as LiveMetrics,
      true,
    );
    return store;
  };

  it("crashes every server in the selected server's zone of its region", () => {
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
    ]);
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
