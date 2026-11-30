import { parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { twoServers } from "../examples";
import { useDesignStore } from "./design-store";
import { simulationKey } from "./simulation-design";

describe("design store", () => {
  it("saves a moved node's position, rounded, and keeps the design valid", () => {
    useDesignStore.getState().setDesign(twoServers);
    useDesignStore.getState().moveNode("lb", { x: 10.4, y: -20.6 });
    const { design } = useDesignStore.getState();
    expect(design.nodes.find((n) => n.id === "lb")?.position).toEqual({ x: 10, y: -21 });
    expect(design.nodes.find((n) => n.id === "api-1")?.position).toBeUndefined();
    expect(parseDesign(design).ok).toBe(true);
  });
});

describe("simulationKey", () => {
  it("ignores where nodes sit, but not what they are", () => {
    const moved = { ...twoServers, nodes: twoServers.nodes.map((n) => ({ ...n, position: { x: 1, y: 2 } })) };
    expect(simulationKey(moved)).toBe(simulationKey(twoServers));

    const changed = {
      ...twoServers,
      nodes: twoServers.nodes.map((n) => (n.type === "clients" ? { ...n, requestsPerSecond: 10 } : n)),
    };
    expect(simulationKey(changed)).not.toBe(simulationKey(twoServers));
  });
});
