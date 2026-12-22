import { parseDesign } from "@sdi/schema";
import { beforeEach, describe, expect, it } from "vitest";
import { layoutDesign } from "../canvas/layout";
import { twoServers } from "../examples";
import { canConnect, HISTORY_LIMIT, nextNodeId, restoreDesign, useDesignStore } from "./design-store";
import { describeProblems, simulationKey, trafficRates } from "./simulation-design";

const store = () => useDesignStore.getState();
const isValid = () => parseDesign(store().design).ok;

beforeEach(() => {
  store().setDesign(twoServers);
  useDesignStore.setState({ past: [], future: [], selectedId: undefined, selectedEdge: undefined });
});

describe("design store", () => {
  it("saves a moved node's position, rounded, and keeps the design valid", () => {
    store().moveNode("lb", { x: 10.4, y: -20.6 });
    expect(store().design.nodes.find((n) => n.id === "lb")?.position).toEqual({ x: 10, y: -21 });
    expect(store().design.nodes.find((n) => n.id === "api-1")?.position).toBeUndefined();
    expect(isValid()).toBe(true);
  });

  it("adds a server and connects it to the load balancer", () => {
    const id = store().addNode("server");
    expect(id).toBe("server-1");
    store().connect("lb", id);
    expect(isValid()).toBe(true);
    expect(store().design.edges).toContainEqual({ from: "lb", to: "server-1" });
  });

  it("places new nodes without overlapping and keeps existing nodes where they are shown", () => {
    const first = store().addNode("server");
    const second = store().addNode("server");
    const positions = store().design.nodes.map((n) => n.position);
    expect(positions.every((p) => p !== undefined)).toBe(true);
    const a = store().design.nodes.find((n) => n.id === first)!.position!;
    const b = store().design.nodes.find((n) => n.id === second)!.position!;
    expect(a).not.toEqual(b);
  });

  it("removes nodes with their connections, and single connections", () => {
    store().remove(["api-2"], []);
    expect(store().design.nodes.map((n) => n.id)).toEqual(["users", "lb", "api-1"]);
    expect(store().design.edges).toEqual([
      { from: "users", to: "lb" },
      { from: "lb", to: "api-1" },
    ]);
    store().remove([], ["lb->api-1"]);
    // The load balancer now sends nowhere, so the design cannot run.
    expect(isValid()).toBe(false);
  });

  it("does not add the same connection twice", () => {
    store().connect("lb", "api-1");
    expect(store().design.edges.filter((e) => e.from === "lb" && e.to === "api-1")).toHaveLength(1);
  });
});

describe("annotations", () => {
  it("adds a note and a boundary with their own ids, which undo removes", () => {
    const note = store().addAnnotation("note", { x: 10, y: 20 });
    const boundary = store().addAnnotation("boundary");
    expect(note).toBe("note-1");
    expect(boundary).toBe("boundary-1");
    expect(store().design.annotations.map((a) => a.kind)).toEqual(["note", "boundary"]);
    store().undo();
    expect(store().design.annotations.map((a) => a.id)).toEqual(["note-1"]);
  });

  it("places a new boundary around the whole design, and new notes below it without stacking", () => {
    const positions = layoutDesign(store().design);
    store().addAnnotation("boundary");
    const boundary = store().design.annotations[0]!;
    if (boundary.kind !== "boundary") throw new Error("expected a boundary");
    for (const { x, y } of positions.values()) {
      expect(x).toBeGreaterThan(boundary.position.x);
      expect(y).toBeGreaterThan(boundary.position.y);
      expect(x).toBeLessThan(boundary.position.x + boundary.size.width);
      expect(y).toBeLessThan(boundary.position.y + boundary.size.height);
    }
    store().addAnnotation("note");
    store().addAnnotation("note");
    const [first, second] = store().design.annotations.filter((a) => a.kind === "note");
    expect(first!.position.y).toBeGreaterThan(Math.max(...[...positions.values()].map((p) => p.y)));
    expect(second!.position).not.toEqual(first!.position);
  });

  it("moves, edits and removes an annotation like a component", () => {
    const id = store().addAnnotation("note", { x: 0, y: 0 });
    store().moveNode(id, { x: 40.4, y: 50.6 });
    expect(store().design.annotations[0]?.position).toEqual({ x: 40, y: 51 });
    const note = store().design.annotations[0]!;
    if (note.kind === "note") store().updateAnnotation({ ...note, text: "Retries need idempotency keys" });
    expect(store().design.annotations[0]).toMatchObject({ text: "Retries need idempotency keys" });
    store().remove([id], []);
    expect(store().design.annotations).toEqual([]);
  });

  it("adds no undo step for an annotation edit that changes nothing", () => {
    const id = store().addAnnotation("note", { x: 0, y: 0 });
    const pastBefore = store().past.length;
    store().updateAnnotation({ ...store().design.annotations[0]! });
    store().updateAnnotation({ id: "missing", kind: "note", text: "x", position: { x: 0, y: 0 } });
    expect(store().past).toHaveLength(pastBefore);
    expect(store().design.annotations.map((a) => a.id)).toEqual([id]);
  });

  it("gives a dropped boundary a modest size of its own", () => {
    store().addAnnotation("boundary", { x: 900, y: 50 });
    const boundary = store().design.annotations[0]!;
    expect(boundary.kind === "boundary" && boundary.size).toEqual({ width: 320, height: 200 });
  });

  it("keeps a boundary within the sizes a saved design allows", () => {
    store().addAnnotation("boundary", { x: 0, y: 0 });
    const boundary = store().design.annotations[0]!;
    if (boundary.kind !== "boundary") throw new Error("expected a boundary");
    store().updateAnnotation({ ...boundary, size: { width: 50_000, height: 10 } });
    const after = store().design.annotations[0]!;
    expect(after.kind === "boundary" && after.size).toEqual({ width: 10_000, height: 40 });
  });

  it("adds a planned component named after its kind, which the simulation ignores", () => {
    const before = simulationKey(store().design);
    const id = store().addAnnotation("sketch", { x: 0, y: 0 }, "objectStorage");
    expect(id).toBe("object-storage-1");
    expect(store().design.annotations[0]).toMatchObject({
      kind: "sketch",
      component: "objectStorage",
      label: "Object storage",
    });
    expect(simulationKey(store().design)).toBe(before);
  });

  it("keeps the run when the design's own targets change, since they are not simulated", () => {
    const before = simulationKey(store().design);
    store().setTargets([{ metric: "latencyP99Ms", max: 100 }]);
    expect(store().design.targets).toEqual([{ metric: "latencyP99Ms", max: 100 }]);
    expect(simulationKey(store().design)).toBe(before);
  });

  it("places planned components added by click beside the design without stacking them", () => {
    store().addAnnotation("sketch", undefined, "cdn");
    store().addAnnotation("sketch", undefined, "dns");
    const [first, second] = store().design.annotations;
    const rightmost = Math.max(...[...layoutDesign(store().design).values()].map((p) => p.x));
    expect(first!.position.x).toBeGreaterThan(rightmost);
    expect(second!.position).not.toEqual(first!.position);
  });

  it("links a component to a planned one with a drawn link, not a simulated connection", () => {
    const cdn = store().addAnnotation("sketch", { x: 0, y: 0 }, "cdn");
    const before = simulationKey(store().design);
    const edges = store().design.edges.length;
    expect(canConnect(store().design, "users", cdn)).toBe(true);
    store().connect("users", cdn);
    store().connect("users", cdn);
    expect(store().design.links).toEqual([{ from: "users", to: cdn }]);
    expect(store().design.edges).toHaveLength(edges);
    expect(simulationKey(store().design)).toBe(before);
    expect(canConnect(store().design, "users", cdn)).toBe(false);
    store().remove([cdn], []);
    expect(store().design.links).toEqual([]);
  });

  it("duplicates a server with its settings and the same connections in and out", () => {
    // twoServers: users -> lb -> api-1, api-2.
    const copy = store().duplicateNode("api-1");
    expect(copy).toBe("api-3");
    const design = store().design;
    const original = design.nodes.find((n) => n.id === "api-1")!;
    const duplicate = design.nodes.find((n) => n.id === "api-3")!;
    const { id: _a, position: _pa, ...settings } = original;
    const { id: _b, position: _pb, ...copied } = duplicate;
    expect(copied).toEqual(settings);
    expect(design.edges).toContainEqual({ from: "lb", to: "api-3" });
    expect(parseDesign(design).ok).toBe(true);
    // One undo step removes the copy and its connections together.
    store().undo();
    expect(store().design.nodes.some((n) => n.id === "api-3")).toBe(false);
    expect(store().design.edges.some((e) => e.to === "api-3")).toBe(false);
  });

  it("does not give the users a second connection when a load balancer is duplicated", () => {
    const copy = store().duplicateNode("lb")!;
    const edges = store().design.edges;
    expect(edges.filter((e) => e.from === "users")).toEqual([{ from: "users", to: "lb" }]);
    expect(edges).toContainEqual({ from: copy, to: "api-1" });
    expect(edges).toContainEqual({ from: copy, to: "api-2" });
  });

  it("breaks no rule for existing components when a cache, database, copy, queue or external service is duplicated", () => {
    // Servers and workers use at most one of each, so the copies are left for the learner to connect.
    const withData = {
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 0 },
        { id: "api", type: "server", cores: 2, queueCapacity: 10, serviceTime: { kind: "constant", ms: 1 } },
        {
          id: "cache",
          type: "cache",
          capacityItems: 10,
          maxConnections: 10,
          lookupTime: { kind: "constant", ms: 0.01 },
        },
        {
          id: "db",
          type: "database",
          cores: 2,
          maxConnections: 10,
          readTime: { kind: "constant", ms: 1 },
          writeTime: { kind: "constant", ms: 1 },
        },
        {
          id: "db-copy",
          type: "database",
          cores: 2,
          maxConnections: 10,
          readTime: { kind: "constant", ms: 1 },
          writeTime: { kind: "constant", ms: 1 },
        },
        { id: "jobs", type: "queue", maxDepth: 100 },
        { id: "worker-1", type: "worker", cores: 1, serviceTime: { kind: "constant", ms: 1 } },
        { id: "payments", type: "external_service", responseTime: { kind: "constant", ms: 1 } },
      ],
      edges: [
        { from: "db", to: "db-copy" },
        { from: "api", to: "payments" },
        { from: "users", to: "api" },
        { from: "api", to: "cache" },
        { from: "api", to: "db" },
        { from: "api", to: "jobs" },
        { from: "jobs", to: "worker-1" },
      ],
    };
    // The same with a server group or a function in place of the server: each uses one of each too.
    const callers = [
      withData.nodes[1],
      {
        id: "api",
        type: "server_group",
        cores: 2,
        queueCapacity: 10,
        serviceTime: { kind: "constant", ms: 1 },
      },
      { id: "api", type: "function", serviceTime: { kind: "constant", ms: 1 } },
    ];
    for (const caller of callers) {
      const parsed = parseDesign({
        ...withData,
        nodes: withData.nodes.map((n) => (n.id === "api" ? caller : n)),
      });
      if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
      for (const id of ["cache", "db", "db-copy", "jobs", "payments"]) {
        store().setDesign(parsed.design);
        const copy = store().duplicateNode(id)!;
        const result = parseDesign(store().design);
        // Only the copy may still need wiring, as a new queue from the palette does (it needs workers).
        const errors = result.ok ? [] : result.errors;
        expect(
          errors.filter((error) => !error.includes(`"${copy}"`)),
          `${caller!.type}: ${id}`,
        ).toEqual([]);
      }
    }
  });

  it("leaves a copied stream for the learner to connect, since a server publishes to only one", () => {
    const parsed = parseDesign({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 0 },
        { id: "api", type: "server", cores: 2, queueCapacity: 10, serviceTime: { kind: "constant", ms: 1 } },
        { id: "events", type: "stream", partitions: 2 },
        { id: "reader-1", type: "worker", cores: 1, serviceTime: { kind: "constant", ms: 1 } },
      ],
      edges: [
        { from: "users", to: "api" },
        { from: "api", to: "events" },
        { from: "events", to: "reader-1" },
      ],
    });
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    store().setDesign(parsed.design);
    const copy = store().duplicateNode("events")!;
    expect(store().design.edges.filter((edge) => edge.from === copy || edge.to === copy)).toEqual([]);
    const result = parseDesign(store().design);
    const errors = result.ok ? [] : result.errors;
    expect(errors.filter((error) => !error.includes(`"${copy}"`))).toEqual([]);
  });

  it("keeps a copy's id within the 64 characters an id may have", () => {
    const long = "a".repeat(64);
    store().setDesign({
      ...twoServers,
      nodes: twoServers.nodes.map((n) => (n.id === "api-2" ? { ...n, id: long } : n)),
      edges: twoServers.edges.map((e) => (e.to === "api-2" ? { ...e, to: long } : e)),
    });
    const copy = store().duplicateNode(long)!;
    expect(copy.length).toBeLessThanOrEqual(64);
    expect(parseDesign(store().design).ok).toBe(true);
  });

  it("labels a link, and removes the label when it is cleared, each as one undo step", () => {
    const cdn = store().addAnnotation("sketch", { x: 0, y: 0 }, "cdn");
    store().connect("users", cdn);
    store().labelLink(`users->${cdn}`, "  static files ");
    expect(store().design.links).toEqual([{ from: "users", to: cdn, label: "static files" }]);
    store().labelLink(`users->${cdn}`, "static files");
    store().undo();
    expect(store().design.links).toEqual([{ from: "users", to: cdn }]);
    store().redo();
    store().labelLink(`users->${cdn}`, "");
    expect(store().design.links).toEqual([{ from: "users", to: cdn }]);
  });

  it("removes a link on its own by its key", () => {
    const cdn = store().addAnnotation("sketch", { x: 0, y: 0 }, "cdn");
    store().connect("users", cdn);
    store().remove([], [`users->${cdn}`]);
    expect(store().design.links).toEqual([]);
    expect(store().design.annotations).toHaveLength(1);
  });

  it("never places a component added by click on top of a planned component", () => {
    for (let i = 0; i < 3; i++) {
      store().addAnnotation("sketch", undefined, "cdn");
      const id = store().addNode("server");
      const server = store().design.nodes.find((node) => node.id === id)!.position!;
      for (const sketch of store().design.annotations) {
        const apart =
          Math.abs(sketch.position.x - server.x) >= 50 || Math.abs(sketch.position.y - server.y) >= 50;
        expect(apart).toBe(true);
      }
    }
  });

  it("does not restart the simulation when only annotations change", () => {
    const before = simulationKey(store().design);
    store().addAnnotation("note");
    expect(simulationKey(store().design)).toBe(before);
  });
});

describe("addNode", () => {
  it("places a dropped node where it was dropped, in whole canvas units", () => {
    const id = store().addNode("cache", { x: 410.6, y: -80.2 });
    expect(store().design.nodes.find((node) => node.id === id)?.position).toEqual({ x: 411, y: -80 });
  });
});

describe("loads", () => {
  it("counts loading a different design, so the canvas fits it into view", () => {
    const before = store().loads;
    store().setDesign({ schemaVersion: 2, nodes: [], edges: [], annotations: [], links: [] });
    expect(store().loads).toBe(before + 1);
  });

  it("does not count loading the design already shown", () => {
    const before = store().loads;
    store().setDesign(store().design);
    expect(store().loads).toBe(before);
  });
});

describe("renaming a node", () => {
  it("renames it everywhere it appears, as one undo step", () => {
    store().select("api-1");
    store().selectEdge("lb->api-1");
    expect(store().renameNode("api-1", "checkout")).toBeUndefined();
    const ids = store().design.nodes.map((n) => n.id);
    expect(ids).toContain("checkout");
    expect(ids).not.toContain("api-1");
    expect(store().design.edges).toContainEqual({ from: "lb", to: "checkout" });
    expect(store().selectedId).toBe("checkout");
    store().undo();
    expect(store().design).toBe(twoServers);
  });

  it("renames the node's links to planned components", () => {
    const cdn = store().addAnnotation("sketch", { x: 0, y: 0 }, "cdn");
    store().connect(cdn, "lb");
    store().renameNode("lb", "edge");
    expect(store().design.links).toContainEqual({ from: cdn, to: "edge" });
  });

  it("refuses a name that is taken or not a valid id, and changes nothing", () => {
    const before = store().design;
    expect(store().renameNode("api-1", "api-2")).toMatch(/already/);
    expect(store().renameNode("api-1", "Big Server")).toMatch(/lower-case/);
    expect(store().renameNode("api-1", "")).toBeDefined();
    expect(store().design).toBe(before);
  });

  it("does nothing when the name stays the same", () => {
    expect(store().renameNode("api-1", "api-1")).toBeUndefined();
    expect(store().past).toHaveLength(0);
  });
});

describe("undo and redo", () => {
  const ids = () => store().design.nodes.map((n) => n.id);

  it("undoes and redoes edits in order", () => {
    store().addNode("server");
    store().connect("lb", "server-1");
    store().undo();
    expect(store().design.edges).not.toContainEqual({ from: "lb", to: "server-1" });
    expect(ids()).toContain("server-1");
    store().undo();
    expect(store().design).toBe(twoServers);
    store().redo();
    store().redo();
    expect(store().design.edges).toContainEqual({ from: "lb", to: "server-1" });
  });

  it("forgets what was undone when a new edit is made", () => {
    store().addNode("server");
    store().undo();
    store().addNode("load_balancer");
    expect(store().future).toEqual([]);
    store().redo();
    expect(ids()).not.toContain("server-1");
  });

  it("records nothing for edits that change nothing", () => {
    store().connect("lb", "api-1");
    store().remove(["no-such-node"], []);
    store().moveNode("lb", { x: 10, y: 20 });
    store().moveNode("lb", { x: 10.2, y: 19.8 });
    expect(store().past).toHaveLength(1);
  });

  it("undoes loading a whole design", () => {
    store().setDesign({ schemaVersion: 2, nodes: [], edges: [], annotations: [], links: [] });
    store().undo();
    expect(store().design).toBe(twoServers);
  });

  it("keeps the selection only while the selected node exists", () => {
    store().addNode("server");
    store().select("server-1");
    store().undo();
    expect(store().selectedId).toBeUndefined();
    store().select("api-1");
    store().redo();
    expect(store().selectedId).toBe("api-1");
  });

  it("keeps a selected connection only while it exists", () => {
    store().selectEdge("users->lb");
    store().remove([], ["users->lb"]);
    expect(store().selectedEdge).toBeUndefined();
    store().selectEdge("lb->api-1");
    store().undo();
    expect(store().selectedEdge).toBe("lb->api-1");
  });

  it("drops the selected connection when another design is loaded", () => {
    store().selectEdge("users->lb");
    store().setDesign({ ...twoServers });
    expect(store().selectedEdge).toBeUndefined();
    store().selectEdge("users->lb");
    store().replaceDesign(twoServers);
    expect(store().selectedEdge).toBeUndefined();
  });

  describe("edits in one group", () => {
    const api = () => store().design.nodes.find((n) => n.id === "api-1")!;
    const setCores = (cores: number, group?: string) => {
      const node = api();
      if (node.type === "server") store().updateNode({ ...node, cores }, group);
    };

    it("are one undo step", () => {
      setCores(2, "typing");
      setCores(20, "typing");
      setCores(24, "typing");
      expect(store().past).toHaveLength(1);
      store().undo();
      expect(store().design).toBe(twoServers);
      store().redo();
      expect(api()).toMatchObject({ cores: 24 });
    });

    it("start a new step for another group, or after any other edit", () => {
      setCores(2, "first");
      setCores(3, "second");
      store().moveNode("lb", { x: 5, y: 5 });
      setCores(4, "second");
      expect(store().past).toHaveLength(4);
    });

    it("start a new step after an undo", () => {
      setCores(2, "typing");
      setCores(3, "typing");
      store().undo();
      setCores(5, "typing");
      expect(store().past).toHaveLength(1);
      expect(store().past[0]).toBe(twoServers);
    });

    it("are separate steps without a group", () => {
      setCores(2);
      setCores(3);
      expect(store().past).toHaveLength(2);
    });
  });

  it("keeps at most HISTORY_LIMIT designs", () => {
    for (let i = 0; i <= HISTORY_LIMIT; i++) store().moveNode("lb", { x: i, y: 0 });
    expect(store().past).toHaveLength(HISTORY_LIMIT);
  });

  it("does nothing when there is nothing to undo or redo", () => {
    store().undo();
    store().redo();
    expect(store().design).toBe(twoServers);
  });
});

describe("restoreDesign", () => {
  it("restores a saved design, upgrading an older format", () => {
    const { schemaVersion: _, ...rest } = twoServers;
    const version1 = {
      ...rest,
      schemaVersion: 1,
      nodes: twoServers.nodes.map((n) => {
        if (n.type !== "clients") return n;
        const { writeShare: _w, ...old } = n;
        return old;
      }),
    };
    expect(restoreDesign({ design: version1 })).toMatchObject({ schemaVersion: 2 });
    expect(restoreDesign({ design: twoServers })).toEqual(twoServers);
  });

  it("ignores saved data that is not a design", () => {
    expect(restoreDesign(undefined)).toBeUndefined();
    expect(restoreDesign({ design: { schemaVersion: 2, nodes: "broken" } })).toBeUndefined();
  });
});

describe("canConnect", () => {
  it("allows connections that can be part of a valid design", () => {
    store().addNode("load_balancer");
    expect(canConnect(store().design, "lb", "lb-1")).toBe(true);
    expect(canConnect(store().design, "lb-1", "api-1")).toBe(true);
  });

  it("lets servers, and only servers, connect to a database", () => {
    const db = store().addNode("database");
    expect(db).toBe("db-1");
    expect(canConnect(store().design, "api-1", db)).toBe(true);
    expect(canConnect(store().design, "lb", db)).toBe(false);
    expect(canConnect(store().design, "users", db)).toBe(false);
    expect(canConnect(store().design, db, "api-1")).toBe(false);
    store().connect("api-1", db);
    store().connect("api-2", db);
    expect(isValid()).toBe(true);
  });

  it("lets only servers use a cache, next to a database", () => {
    const cache = store().addNode("cache");
    const db = store().addNode("database");
    expect(canConnect(store().design, "api-1", cache)).toBe(true);
    expect(canConnect(store().design, "lb", cache)).toBe(false);
    expect(canConnect(store().design, cache, db)).toBe(false);
    store().connect("api-1", cache);
    expect(isValid()).toBe(false);
    store().connect("api-1", db);
    expect(isValid()).toBe(true);
  });

  it("refuses connections that can never be valid", () => {
    const design = store().design;
    expect(canConnect(design, "lb", "lb")).toBe(false);
    expect(canConnect(design, "lb", "users")).toBe(false);
    expect(canConnect(design, "api-1", "api-2")).toBe(false);
    expect(canConnect(design, "lb", "api-1")).toBe(false);
  });

  it("refuses a connection that would close a loop", () => {
    store().addNode("load_balancer");
    store().connect("lb", "lb-1");
    expect(canConnect(store().design, "lb-1", "lb")).toBe(false);
  });
});

describe("nextNodeId", () => {
  it("picks the first free number", () => {
    expect(nextNodeId(twoServers, "load_balancer")).toBe("lb-1");
    expect(nextNodeId(twoServers, "clients")).toBe("clients-1");
  });
});

describe("describeProblems", () => {
  it("gives a starting hint for an empty design", () => {
    const empty = { schemaVersion: 2 as const, nodes: [], edges: [], annotations: [], links: [] };
    const parsed = parseDesign(empty);
    if (parsed.ok) throw new Error("expected problems");
    expect(parsed.errors).toEqual(["nodes: A design needs at least one clients node"]);
    expect(describeProblems(empty, parsed.errors)).toEqual([
      "The design is empty. Add Clients, then a Server, and connect them.",
    ]);
  });

  it("drops the location of problems with the whole design", () => {
    expect(describeProblems(twoServers, ["edges: Connections form a loop (a -> b -> a)"])).toEqual([
      "Connections form a loop (a -> b -> a)",
    ]);
  });

  it("names nodes instead of list positions", () => {
    store().remove([], ["lb->api-1", "lb->api-2"]);
    const parsed = parseDesign(store().design);
    if (parsed.ok) throw new Error("expected problems");
    expect(describeProblems(store().design, parsed.errors)).toEqual([
      'lb: Load balancer "lb" must connect to at least one node',
    ]);
  });
});

describe("simulationKey", () => {
  it("ignores where nodes sit and how much traffic the clients send, but not what the nodes are", () => {
    const moved = { ...twoServers, nodes: twoServers.nodes.map((n) => ({ ...n, position: { x: 1, y: 2 } })) };
    expect(simulationKey(moved)).toBe(simulationKey(twoServers));

    const busier = {
      ...twoServers,
      nodes: twoServers.nodes.map((n) => (n.type === "clients" ? { ...n, requestsPerSecond: 10 } : n)),
    };
    expect(simulationKey(busier)).toBe(simulationKey(twoServers));
    expect(trafficRates(busier)).toEqual({ users: 10 });

    const bigger = {
      ...twoServers,
      nodes: twoServers.nodes.map((n) => (n.type === "server" ? { ...n, cores: 8 } : n)),
    };
    expect(simulationKey(bigger)).not.toBe(simulationKey(twoServers));
  });
});
