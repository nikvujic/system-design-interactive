import { parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { twoServers } from "../examples";
import { COLUMN_WIDTH, layoutDesign } from "./layout";
import { heat } from "./nodes";
import { toFlow } from "./to-flow";

describe("layoutDesign", () => {
  it("places nodes in columns by distance from the clients", () => {
    const positions = layoutDesign(twoServers);
    expect(positions.get("users")).toEqual({ x: 0, y: 0 });
    expect(positions.get("lb")).toEqual({ x: COLUMN_WIDTH, y: 0 });
    const api1 = positions.get("api-1")!;
    const api2 = positions.get("api-2")!;
    expect(api1.x).toBe(2 * COLUMN_WIDTH);
    expect(api2.x).toBe(2 * COLUMN_WIDTH);
    // The two servers are stacked, centered on the row of the load balancer.
    expect(api1.y).toBe(-api2.y);
    expect(api1.y).not.toBe(0);
  });

  it("keeps saved positions", () => {
    const parsed = parseDesign({
      ...twoServers,
      nodes: twoServers.nodes.map((node) =>
        node.id === "lb" ? { ...node, position: { x: 5, y: 7 } } : node,
      ),
    });
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    expect(layoutDesign(parsed.design).get("lb")).toEqual({ x: 5, y: 7 });
  });
});

describe("toFlow", () => {
  it("gives each card the place it runs in, from its load balancer when it has none of its own", () => {
    const parsed = parseDesign({
      ...twoServers,
      nodes: twoServers.nodes.map((node) => (node.id === "lb" ? { ...node, location: "europe" } : node)),
    });
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const places = Object.fromEntries(
      toFlow(parsed.design).nodes.map((n) => [n.id, "node" in n.data ? n.data.place : undefined]),
    );
    expect(places).toMatchObject({ users: "none", lb: "europe", "api-1": "europe", "api-2": "europe" });
  });

  it("turns design nodes and connections into canvas nodes and edges", () => {
    const { nodes, edges } = toFlow(twoServers);
    expect(nodes.map((n) => [n.id, n.type])).toEqual([
      ["users", "clients"],
      ["lb", "load_balancer"],
      ["api-1", "server"],
      ["api-2", "server"],
    ]);
    expect(edges.map((e) => [e.id, e.type, e.type === "traffic" ? e.data?.index : undefined])).toEqual([
      ["users->lb", "traffic", 0],
      ["lb->api-1", "traffic", 1],
      ["lb->api-2", "traffic", 2],
    ]);
  });
});

describe("toFlow with planned components", () => {
  it("draws a link as a link edge carrying its label", () => {
    const design = {
      ...twoServers,
      annotations: [
        {
          id: "cdn-1",
          kind: "sketch" as const,
          component: "cdn" as const,
          label: "CDN",
          position: { x: 0, y: 0 },
        },
      ],
      links: [{ from: "users", to: "cdn-1", label: "images" }],
    };
    const link = toFlow(design).edges.find((e) => e.type === "link");
    expect(link).toMatchObject({ id: "users->cdn-1", data: { label: "images" } });
  });
});

describe("heat", () => {
  it("grades utilization", () => {
    expect(heat(undefined)).toBe("idle");
    expect(heat(0.6)).toBe("ok");
    expect(heat(0.75)).toBe("busy");
    expect(heat(1)).toBe("saturated");
    expect(heat(0.4, true)).toBe("saturated");
  });
});
