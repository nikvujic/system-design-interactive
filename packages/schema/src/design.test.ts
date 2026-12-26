import { describe, expect, it } from "vitest";
import { canSendTo, DESIGN_SCHEMA_VERSION, nodeJsonSchema, parseDesign, parseDraftDesign } from "./design";
import { migrateDesign } from "./migrations";
import { copiesNeeded } from "./nodes/nosql-database";
import { nodePlaces, roundTripBetween } from "./places";

const server = (id: string) => ({
  id,
  type: "server",
  cores: 4,
  queueCapacity: 100,
  serviceTime: { kind: "lognormal", medianMs: 2, p99Ms: 8 },
});

const database = (id: string) => ({
  id,
  type: "database",
  cores: 4,
  maxConnections: 200,
  readTime: { kind: "lognormal", medianMs: 0.5, p99Ms: 2.5 },
  writeTime: { kind: "lognormal", medianMs: 0.5, p99Ms: 2.5 },
});

const nosql = (id: string, settings: object = {}) => ({
  id,
  type: "nosql_database",
  cores: 2,
  maxConnections: 200,
  readTime: { kind: "lognormal", medianMs: 1, p99Ms: 5 },
  writeTime: { kind: "lognormal", medianMs: 1, p99Ms: 5 },
  ...settings,
});

const cache = (id: string) => ({
  id,
  type: "cache",
  capacityItems: 10_000,
  maxConnections: 10_000,
  lookupTime: { kind: "constant", ms: 0.01 },
});

const queue = (id: string) => ({ id, type: "queue", maxDepth: 10_000 });

const worker = (id: string) => ({
  id,
  type: "worker",
  cores: 2,
  serviceTime: { kind: "constant", ms: 20 },
});

/** Users -> server, which hands slow work to a queue that two workers take it from, writing to a database. */
function backgroundWork() {
  return {
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 500, writeShare: 0 },
      server("api"),
      queue("jobs"),
      worker("worker-1"),
      worker("worker-2"),
      database("db"),
    ],
    edges: [
      { from: "users", to: "api" },
      { from: "api", to: "jobs" },
      { from: "jobs", to: "worker-1" },
      { from: "jobs", to: "worker-2" },
      { from: "worker-1", to: "db" },
      { from: "worker-2", to: "db" },
    ],
  };
}

/** Users -> load balancer -> two servers: the example from the docs. */
function validDesign() {
  return {
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 2000, writeShare: 0 },
      { id: "lb", type: "load_balancer" },
      server("api-1"),
      server("api-2"),
    ],
    edges: [
      { from: "users", to: "lb" },
      { from: "lb", to: "api-1" },
      { from: "lb", to: "api-2" },
    ],
  };
}

function errorsOf(input: unknown): string[] {
  const result = parseDesign(input);
  if (result.ok) throw new Error("expected the design to be rejected");
  return result.errors;
}

describe("parseDesign", () => {
  it("accepts a valid design and fills in defaults", () => {
    const result = parseDesign(validDesign());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const lb = result.design.nodes.find((n) => n.id === "lb");
    expect(lb).toEqual({
      id: "lb",
      type: "load_balancer",
      algorithm: "round_robin",
      healthCheckIntervalMs: 0,
      unhealthyAfter: 2,
      ejectAfterErrors: 0,
      ejectForSeconds: 10,
      location: "none",
      dnsWeight: 1,
    });
    // Designs saved before requests asked for data items get the default items.
    const users = result.design.nodes.find((n) => n.id === "users");
    expect(users).toMatchObject({ dataItems: 100_000, popularitySkew: 1 });
  });

  it("gives a cache saved without expiry settings items that never expire, each fetched by every miss", () => {
    const result = parseDraftDesign({
      schemaVersion: DESIGN_SCHEMA_VERSION,
      nodes: [cache("cache")],
      edges: [],
    });
    if (!result.ok) throw new Error(result.errors.join("\n"));
    expect(result.design.nodes[0]).toMatchObject({ ttlSeconds: 0, onMiss: "every_request_fetches" });
  });

  it("points at the exact field when a value has the wrong type", () => {
    const design = validDesign();
    (design.nodes[2] as Record<string, unknown>).cores = "four";
    const errors = errorsOf(design);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^nodes\[2\]\.cores: /);
  });

  it("rejects an unknown component type", () => {
    const design = validDesign();
    design.nodes.push({ id: "x", type: "mainframe" } as never);
    expect(errorsOf(design)[0]).toMatch(/^nodes\[4\]\.type: /);
  });

  it("rejects a file from a different schema version", () => {
    expect(errorsOf({ ...validDesign(), schemaVersion: 99 })[0]).toMatch(/^schemaVersion: /);
  });

  it("rejects a lognormal service time whose p99 is below its median", () => {
    const design = validDesign();
    design.nodes[2] = { ...server("api-1"), serviceTime: { kind: "lognormal", medianMs: 8, p99Ms: 2 } };
    expect(errorsOf(design)).toEqual([
      "nodes[2].serviceTime.p99Ms: p99 must be at least the typical (median) time",
    ]);
  });

  it("rejects a database with fewer connections than cores", () => {
    const design = validDesign();
    design.nodes.push({ ...database("db"), maxConnections: 2 } as never);
    expect(errorsOf(design)).toEqual([
      "nodes[4].maxConnections: Max connections must be at least the number of cores",
    ]);
  });

  describe("graph rules", () => {
    it("rejects connections to nodes that don't exist", () => {
      const design = validDesign();
      design.edges.push({ from: "lb", to: "api-3" });
      expect(errorsOf(design)).toContain('edges[3].to: Unknown node "api-3"');
    });

    it("rejects duplicate node ids", () => {
      const design = validDesign();
      design.nodes.push(server("api-1"));
      expect(errorsOf(design)).toContain('nodes[4].id: Duplicate node id "api-1"');
    });

    it("requires clients to send to exactly one node", () => {
      const design = validDesign();
      design.edges.push({ from: "users", to: "api-1" });
      expect(errorsOf(design)).toContain('nodes[0]: Clients "users" must connect to exactly one node');
    });

    it("rejects a load balancer with nowhere to send traffic", () => {
      const design = validDesign();
      design.edges = [{ from: "users", to: "lb" }];
      expect(errorsOf(design)).toContain('nodes[1]: Load balancer "lb" must connect to at least one node');
    });

    it("accepts servers sharing a database", () => {
      const design = validDesign();
      design.nodes.push(database("db") as never);
      design.edges.push({ from: "api-1", to: "db" }, { from: "api-2", to: "db" });
      expect(parseDesign(design).ok).toBe(true);
    });

    it("rejects connections between types that cannot call each other", () => {
      const design = validDesign();
      design.nodes.push(database("db") as never);
      design.edges.push(
        { from: "api-1", to: "api-2" },
        { from: "lb", to: "db" },
        { from: "db", to: "api-1" },
      );
      expect(errorsOf(design)).toEqual(
        expect.arrayContaining([
          'edges[3]: Server "api-1" cannot connect to server "api-2"',
          'edges[4]: Load balancer "lb" cannot connect to database "db"',
          'edges[5]: Database "db" cannot connect to server "api-1"',
        ]),
      );
      expect(canSendTo("server", "database")).toBe(true);
      expect(canSendTo("clients", "database")).toBe(false);
    });

    it("rejects a server connected to a database of each kind", () => {
      const design = validDesign();
      design.nodes.push(database("db") as never, nosql("carts") as never);
      design.edges.push({ from: "api-1", to: "db" }, { from: "api-1", to: "carts" });
      expect(errorsOf(design)).toEqual(['nodes[2]: Server "api-1" can connect to only one database']);
    });

    it("accepts a cache in front of a NoSQL database", () => {
      const design = validDesign();
      design.nodes.push(nosql("carts") as never, cache("cache") as never);
      design.edges.push({ from: "api-1", to: "carts" }, { from: "api-1", to: "cache" });
      expect(parseDesign(design).ok).toBe(true);
    });

    describe("with a search index", () => {
      const index = (id: string) => ({
        id,
        type: "search_index",
        cores: 2,
        maxConnections: 100,
        searchTime: { kind: "constant", ms: 10 },
        indexTime: { kind: "constant", ms: 5 },
      });
      const withNodes = (nodes: object[], edges: [string, string][], searchShare = 0.5) => {
        const design = validDesign();
        const clients = design.nodes.find((node) => (node as { type: string }).type === "clients")!;
        Object.assign(clients, { searchShare });
        design.nodes.push(...(nodes as never[]));
        design.edges.push(...edges.map(([from, to]) => ({ from, to })));
        return design;
      };

      it("accepts one that a database feeds and a server searches", () => {
        const design = withNodes(
          [database("db"), index("search")],
          [
            ["api-1", "db"],
            ["api-1", "search"],
            ["db", "search"],
          ],
        );
        expect(parseDesign(design).ok).toBe(true);
      });

      it("rejects one that no database feeds", () => {
        const design = withNodes([index("search")], [["api-1", "search"]]);
        expect(errorsOf(design)).toEqual([
          expect.stringContaining('Search index "search" needs exactly one database connected to it'),
        ]);
      });

      it("rejects searches on a database that finds items only by their key", () => {
        const edges: [string, string][] = [["api-1", "db"]];
        const complaint = expect.stringContaining('"db" finds items only by their key');
        expect(errorsOf(withNodes([nosql("db")], edges))).toEqual([complaint]);
        expect(errorsOf(withNodes([{ ...database("db"), shards: 2 }], edges))).toEqual([complaint]);
        expect(parseDesign(withNodes([nosql("db")], edges, 0)).ok).toBe(true);
      });

      it("lets a server whose own users never search use such a database", () => {
        const design = withNodes(
          [
            database("db"),
            index("search"),
            { ...server("carts-api"), id: "carts-api" },
            nosql("carts"),
            { id: "others", type: "clients", requestsPerSecond: 10, writeShare: 0 },
          ],
          [
            ["api-1", "db"],
            ["api-1", "search"],
            ["db", "search"],
            ["others", "carts-api"],
            ["carts-api", "carts"],
          ],
        );
        const result = parseDesign(design);
        expect(result.ok ? [] : result.errors).toEqual([]);
      });

      it("rejects one fed by a database that a copy can take over from", () => {
        const design = withNodes(
          [database("db"), { ...database("copy"), takeOverAfterSeconds: 5 }, index("search")],
          [
            ["api-1", "db"],
            ["api-1", "search"],
            ["db", "copy"],
            ["db", "search"],
          ],
        );
        expect(errorsOf(design)).toEqual([expect.stringContaining("so it cannot feed a search index")]);
      });
    });

    it("rejects a NoSQL database with more copies of an item than machines to hold them", () => {
      const design = validDesign();
      design.nodes.push(nosql("carts", { machines: 2, copies: 3 }) as never);
      design.edges.push({ from: "api-1", to: "carts" });
      expect(errorsOf(design)).toEqual([
        expect.stringContaining(
          "Each copy of an item needs a machine of its own, so copies cannot exceed machines",
        ),
      ]);
    });

    it("gives a NoSQL database three machines with three copies, read and written by quorum", () => {
      const design = validDesign();
      design.nodes.push(nosql("carts") as never);
      design.edges.push({ from: "api-1", to: "carts" });
      const parsed = parseDesign(design);
      expect(parsed.ok && parsed.design.nodes.at(-1)).toMatchObject({
        machines: 3,
        copies: 3,
        readConsistency: "quorum",
        writeConsistency: "quorum",
      });
    });

    it("rejects a server connected to two databases", () => {
      const design = validDesign();
      design.nodes.push(database("db-1") as never, database("db-2") as never);
      design.edges.push({ from: "api-1", to: "db-1" }, { from: "api-1", to: "db-2" });
      expect(errorsOf(design)).toEqual(['nodes[2]: Server "api-1" can connect to only one database']);
    });

    it("accepts a server with a cache and a database, but not with a cache alone", () => {
      const design = validDesign();
      design.nodes.push(database("db") as never, cache("cache") as never);
      design.edges.push({ from: "api-1", to: "cache" });
      const problems = errorsOf(design);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/^nodes\[2\]: Server "api-1" uses a cache but no database/);
      design.edges.push({ from: "api-1", to: "db" });
      expect(parseDesign(design).ok).toBe(true);
    });

    it("rejects connections that form a loop", () => {
      const design = validDesign();
      design.nodes.push({ id: "lb-2", type: "load_balancer" });
      design.edges.push({ from: "lb", to: "lb-2" }, { from: "lb-2", to: "lb" });
      expect(errorsOf(design)).toContain(
        "edges: Connections form a loop (lb -> lb-2 -> lb); requests would circle forever",
      );
    });

    it("reports every problem at once, not just the first", () => {
      const design = validDesign();
      design.edges.push({ from: "lb", to: "ghost" }, { from: "api-1", to: "users" });
      expect(errorsOf(design).length).toBeGreaterThanOrEqual(3);
    });
  });
});

describe("parseDesign with background work", () => {
  it("accepts a server handing work to a queue that workers take it from", () => {
    expect(parseDesign(backgroundWork()).ok).toBe(true);
  });

  it("allows queues only after servers, and workers only after queues", () => {
    expect(canSendTo("server", "queue")).toBe(true);
    expect(canSendTo("queue", "worker")).toBe(true);
    expect(canSendTo("worker", "database")).toBe(true);
    expect(canSendTo("clients", "queue")).toBe(false);
    expect(canSendTo("load_balancer", "worker")).toBe(false);
    expect(canSendTo("queue", "server")).toBe(false);
    expect(canSendTo("worker", "queue")).toBe(false);
  });

  it("needs a worker for every queue and a queue for every worker", () => {
    const design = backgroundWork();
    const noWorkers = { ...design, edges: design.edges.filter((edge) => edge.from !== "jobs") };
    expect(errorsOf(noWorkers)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Queue "jobs" needs at least one worker'),
        expect.stringContaining('Worker "worker-1" needs a queue or a stream to take work from'),
      ]),
    );
  });

  it("lets a worker take work from only one queue and a server hand work to only one", () => {
    const design = backgroundWork();
    design.nodes.push(queue("more"));
    design.edges.push({ from: "api", to: "more" }, { from: "more", to: "worker-1" });
    expect(errorsOf(design)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Server "api" can connect to only one queue'),
        expect.stringContaining('Worker "worker-1" can take work from only one queue'),
      ]),
    );
  });

  it("lets servers and workers call one external service each, and the service call nothing", () => {
    const provider = (id: string) => ({
      id,
      type: "external_service" as const,
      responseTime: { kind: "constant" as const, ms: 100 },
    });
    const design = backgroundWork();
    design.nodes.push(provider("payments") as never);
    design.edges.push({ from: "api", to: "payments" }, { from: "worker-1", to: "payments" });
    expect(parseDesign(design)).toMatchObject({ ok: true });
    design.nodes.push(provider("email") as never);
    design.edges.push(
      { from: "api", to: "email" },
      { from: "worker-1", to: "email" },
      { from: "email", to: "api" },
    );
    expect(errorsOf(design)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Server "api" can connect to only one external service'),
        expect.stringContaining('Worker "worker-1" can connect to only one external service'),
        expect.stringContaining('External service "email" cannot connect to server "api"'),
      ]),
    );
  });

  it("lets a worker write to only one database", () => {
    const design = backgroundWork();
    design.nodes.push(database("db-2"));
    design.edges.push({ from: "worker-1", to: "db-2" });
    expect(errorsOf(design)).toEqual([
      expect.stringContaining('Worker "worker-1" can connect to only one database'),
    ]);
  });
});

describe("parseDesign with a server group", () => {
  const groupDesign = (settings: object = {}, extra: { nodes?: object[]; edges?: object[] } = {}) =>
    parseDesign({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 0 },
        { id: "lb", type: "load_balancer" },
        {
          id: "web",
          type: "server_group",
          cores: 4,
          queueCapacity: 100,
          serviceTime: { kind: "constant", ms: 2 },
          ...settings,
        },
        ...(extra.nodes ?? []),
      ],
      edges: [{ from: "users", to: "lb" }, { from: "lb", to: "web" }, ...(extra.edges ?? [])],
    });

  it("fills in scaling defaults and can sit behind a load balancer", () => {
    const result = groupDesign();
    expect(result.ok && result.design.nodes[2]).toMatchObject({
      minServers: 2,
      maxServers: 10,
      targetUtilization: 0.6,
      bootSeconds: 90,
    });
  });

  it("needs its fewest servers to be no more than its most", () => {
    const result = groupDesign({ minServers: 5, maxServers: 3 });
    expect(result.ok ? [] : result.errors).toEqual([
      "nodes[2].maxServers: The fewest servers cannot be more than the most",
    ]);
  });

  it("calls one database at most, as a server does", () => {
    const database = (id: string) => ({
      id,
      type: "database",
      cores: 2,
      maxConnections: 50,
      readTime: { kind: "constant", ms: 1 },
      writeTime: { kind: "constant", ms: 1 },
    });
    const result = groupDesign(
      {},
      {
        nodes: [database("db-1"), database("db-2")],
        edges: [
          { from: "web", to: "db-1" },
          { from: "web", to: "db-2" },
        ],
      },
    );
    expect(result.ok ? [] : result.errors).toEqual([
      'nodes[2]: Server group "web" can connect to only one database',
    ]);
  });
});

describe("parseDesign with a serverless function", () => {
  const time = { kind: "constant", ms: 1 };
  const db = (id: string) => ({
    id,
    type: "database",
    cores: 4,
    maxConnections: 100,
    readTime: time,
    writeTime: time,
  });
  const functionDesign = (extra: { nodes?: object[]; edges?: object[] } = {}) =>
    parseDesign({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 0 },
        { id: "gateway", type: "api_gateway", rateLimitPerSecond: 0, burst: 100, overheadMs: 1 },
        { id: "fn", type: "function", serviceTime: { kind: "constant", ms: 20 } },
        ...(extra.nodes ?? []),
      ],
      edges: [{ from: "users", to: "gateway" }, { from: "gateway", to: "fn" }, ...(extra.edges ?? [])],
    });

  it("fills in its defaults and can sit behind an API gateway", () => {
    const result = functionDesign();
    expect(result.ok && result.design.nodes[2]).toMatchObject({
      maxConcurrency: 1000,
      coldStartMs: 500,
      keepWarmSeconds: 300,
      alwaysWarm: 0,
    });
  });

  it("calls a database like a server, one at most", () => {
    expect(canSendTo("function", "database")).toBe(true);
    expect(canSendTo("function", "server")).toBe(false);
    const two = functionDesign({
      nodes: [db("db-1"), db("db-2")],
      edges: [
        { from: "fn", to: "db-1" },
        { from: "fn", to: "db-2" },
      ],
    });
    expect(two.ok).toBe(false);
    if (!two.ok)
      expect(two.errors).toContainEqual(
        expect.stringContaining('Function "fn" can connect to only one database'),
      );
  });
});

describe("parseDesign with a stream", () => {
  it("lets a server hand its work to a queue or a stream, but not both", () => {
    const worker = (id: string) => ({
      id,
      type: "worker",
      cores: 1,
      serviceTime: { kind: "constant", ms: 1 },
    });
    const result = parseDesign({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 10, writeShare: 0 },
        { id: "api", type: "server", cores: 1, queueCapacity: 10, serviceTime: { kind: "constant", ms: 1 } },
        { id: "jobs", type: "queue", maxDepth: 100 },
        { id: "events", type: "stream" },
        worker("w-1"),
        worker("w-2"),
      ],
      edges: [
        { from: "users", to: "api" },
        { from: "api", to: "jobs" },
        { from: "api", to: "events" },
        { from: "jobs", to: "w-1" },
        { from: "events", to: "w-2" },
      ],
    });
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.errors).toContainEqual(expect.stringContaining("a queue or a stream, not both"));
  });
});

describe("parseDesign with DNS", () => {
  it("needs a DNS to connect to at least one region", () => {
    const result = parseDesign({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 0 },
        { id: "dns", type: "dns" },
      ],
      edges: [{ from: "users", to: "dns" }],
    });
    expect(result.ok ? [] : result.errors).toEqual([
      `nodes[1]: DNS "dns" must connect to at least one region's entry, such as a load balancer`,
    ]);
  });
});

describe("parseDesign with a CDN and object storage", () => {
  const cdn = (id: string) => ({
    id,
    type: "cdn",
    edgeRoundTripMs: 10,
    cacheableShare: 1,
    capacityItems: 10_000,
    ttlSeconds: 3600,
  });
  const storage = (id: string) => ({
    id,
    type: "object_storage",
    responseTime: { kind: "lognormal", medianMs: 30, p99Ms: 100 },
  });
  /** Users -> CDN -> object storage, the usual way to serve files. */
  const files = () => ({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 500, writeShare: 0, networkRoundTripMs: 150 },
      cdn("edge"),
      storage("files"),
    ],
    edges: [
      { from: "users", to: "edge" },
      { from: "edge", to: "files" },
    ],
  });

  it("accepts users reaching files through a CDN, and a CDN in front of servers", () => {
    expect(parseDesign(files()).ok).toBe(true);
    expect(canSendTo("cdn", "load_balancer")).toBe(true);
    expect(canSendTo("cdn", "server")).toBe(true);
    expect(canSendTo("clients", "object_storage")).toBe(true);
  });

  it("keeps CDNs at the edge and object storage at the end", () => {
    expect(canSendTo("load_balancer", "cdn")).toBe(false);
    expect(canSendTo("server", "cdn")).toBe(false);
    expect(canSendTo("cdn", "database")).toBe(false);
    expect(canSendTo("object_storage", "server")).toBe(false);
  });

  it("needs exactly one origin for a CDN", () => {
    const design = files();
    const noOrigin = { ...design, edges: design.edges.filter((edge) => edge.from !== "edge") };
    expect(errorsOf(noOrigin)).toEqual([
      expect.stringContaining('CDN "edge" must connect to exactly one origin'),
    ]);
  });

  it("puts users next to the servers unless told otherwise, so older designs keep their latency", () => {
    const result = parseDesign(backgroundWork());
    expect(result.ok && result.design.nodes.find((n) => n.type === "clients")).toMatchObject({
      networkRoundTripMs: 0,
    });
  });
});

describe("annotations", () => {
  const note = {
    id: "note-1",
    kind: "note",
    text: "Payments must be idempotent",
    position: { x: 0, y: 200 },
  };
  const boundary = {
    id: "boundary-1",
    kind: "boundary",
    label: "Region: Europe",
    position: { x: -20, y: -20 },
    size: { width: 600, height: 300 },
  };

  it("default to none, so older designs still load", () => {
    const result = parseDesign(validDesign());
    expect(result.ok && result.design.annotations).toEqual([]);
  });

  it("accept notes and boundaries alongside the components, without affecting whether it runs", () => {
    const result = parseDesign({ ...validDesign(), annotations: [note, boundary] });
    expect(result.ok && result.design.annotations).toHaveLength(2);
  });

  it("accept a planned component, such as a CDN, that is drawn but not simulated", () => {
    const cdn = {
      id: "cdn-1",
      kind: "sketch",
      component: "cdn",
      label: "Images CDN",
      position: { x: 0, y: 0 },
    };
    const result = parseDesign({ ...validDesign(), annotations: [cdn] });
    expect(result.ok && result.design.annotations[0]).toEqual(cdn);
    expect(errorsOf({ ...validDesign(), annotations: [{ ...cdn, component: "teleporter" }] })).not.toEqual(
      [],
    );
  });

  it("need ids that no component or other annotation uses", () => {
    const clash = { ...note, id: "api-1" };
    expect(errorsOf({ ...validDesign(), annotations: [clash] })).toEqual([
      expect.stringContaining('Duplicate id "api-1"'),
    ]);
    const draft = parseDraftDesign({ ...validDesign(), annotations: [note, { ...boundary, id: "note-1" }] });
    expect(draft.ok).toBe(false);
  });

  it("can be linked to when planned, with a drawn link that is kept apart from the connections", () => {
    const cdn = { id: "cdn-1", kind: "sketch", component: "cdn", label: "CDN", position: { x: 0, y: 0 } };
    const linked = parseDesign({
      ...validDesign(),
      annotations: [cdn, note],
      links: [{ from: "lb", to: "cdn-1" }],
    });
    expect(linked.ok && linked.design.links).toEqual([{ from: "lb", to: "cdn-1" }]);
    // A link may carry a short label, such as what travels along it.
    const labeled = parseDesign({
      ...validDesign(),
      annotations: [cdn],
      links: [{ from: "lb", to: "cdn-1", label: "images" }],
    });
    expect(labeled.ok && labeled.design.links[0]?.label).toBe("images");
    expect(
      errorsOf({
        ...validDesign(),
        annotations: [cdn],
        links: [{ from: "lb", to: "cdn-1", label: "x".repeat(41) }],
      }),
    ).not.toEqual([]);
    const plain = parseDesign(validDesign());
    expect(plain.ok && plain.design.links).toEqual([]);
    // A link needs a planned component at one end, and both ends must exist.
    expect(errorsOf({ ...validDesign(), links: [{ from: "lb", to: "api-1" }] })).not.toEqual([]);
    expect(
      errorsOf({ ...validDesign(), annotations: [note], links: [{ from: "lb", to: "note-1" }] }),
    ).not.toEqual([]);
    expect(
      errorsOf({ ...validDesign(), annotations: [cdn], links: [{ from: "cdn-1", to: "cdn-1" }] }),
    ).not.toEqual([]);
  });

  it("cannot be connected to", () => {
    const design = { ...validDesign(), annotations: [note] };
    design.edges.push({ from: "lb", to: "note-1" });
    expect(parseDraftDesign(design).ok).toBe(false);
  });
});

describe("nodeJsonSchema", () => {
  it("describes a node type's fields with their limits and labels", () => {
    const server = nodeJsonSchema("server");
    expect(server.properties?.cores).toMatchObject({
      type: "integer",
      minimum: 1,
      maximum: 256,
      title: "Cores",
    });
    expect(server.properties?.queueCapacity?.unit).toBe("requests");
    const variants = server.properties?.serviceTime?.oneOf ?? [];
    expect(variants.map((v) => v.properties?.kind?.const)).toEqual(["constant", "exponential", "lognormal"]);
    expect(variants[2]?.initial).toEqual({ medianMs: 2, p99Ms: 8 });
  });

  it("labels a database's read and write times as their own fields, with the same variants", () => {
    const { readTime, writeTime } = nodeJsonSchema("database").properties ?? {};
    expect([readTime?.title, writeTime?.title]).toEqual(["Read time", "Write time"]);
    expect(readTime?.oneOf).toHaveLength(3);
    expect(nodeJsonSchema("database").properties?.readReplicas).toMatchObject({ minimum: 0, maximum: 5 });
    expect(nodeJsonSchema("server").properties?.serviceTime?.title).toBe("Processing time");
  });

  it("gives every editable field a label", () => {
    for (const type of ["clients", "load_balancer", "server", "database", "cache"] as const) {
      const properties = nodeJsonSchema(type).properties ?? {};
      for (const [name, property] of Object.entries(properties)) {
        if (["id", "type", "position"].includes(name)) continue;
        expect(property.title, `${type}.${name}`).toBeDefined();
      }
    }
  });
});

describe("parseDraftDesign", () => {
  it("accepts a design that is valid field by field but cannot run yet", () => {
    expect(parseDraftDesign({ schemaVersion: 2, nodes: [], edges: [] }).ok).toBe(true);
    const halfBuilt = {
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 0 },
        { id: "lb", type: "load_balancer" },
      ],
      edges: [{ from: "users", to: "lb" }],
    };
    expect(parseDraftDesign(halfBuilt).ok).toBe(true);
    expect(parseDesign(halfBuilt).ok).toBe(false);
  });

  it("refuses bad fields, duplicate ids and connections to missing nodes", () => {
    const result = parseDraftDesign({
      schemaVersion: 2,
      nodes: [
        { id: "a", type: "load_balancer" },
        { id: "a", type: "load_balancer" },
      ],
      edges: [{ from: "a", to: "ghost" }],
    });
    expect(result).toEqual({
      ok: false,
      errors: ['nodes[1].id: Duplicate node id "a"', 'edges[0].to: Unknown node "ghost"'],
    });
    expect(parseDraftDesign({ schemaVersion: 2, nodes: [{ id: "x", type: "server" }], edges: [] }).ok).toBe(
      false,
    );
  });
});

describe("migrateDesign", () => {
  /** A version 1 design: clients without a write share, a database with one query time. */
  const version1 = {
    schemaVersion: 1,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 100 },
      {
        id: "api",
        type: "server",
        cores: 4,
        queueCapacity: 100,
        serviceTime: { kind: "constant", ms: 2 },
      },
      {
        id: "db",
        type: "database",
        cores: 4,
        maxConnections: 200,
        queryTime: { kind: "constant", ms: 1 },
      },
    ],
    edges: [
      { from: "users", to: "api" },
      { from: "api", to: "db" },
    ],
  };

  it("upgrades a version 1 design so it means the same: no writes, queries become reads", () => {
    const result = parseDesign(version1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.design.schemaVersion).toBe(2);
    expect(result.design.nodes[0]).toMatchObject({ writeShare: 0 });
    expect(result.design.nodes[2]).toEqual({
      id: "db",
      type: "database",
      cores: 4,
      maxConnections: 200,
      readReplicas: 0,
      shards: 1,
      readTime: { kind: "constant", ms: 1 },
      writeTime: { kind: "constant", ms: 1 },
      location: "none",
      replication: "asynchronous",
      searchTime: { kind: "lognormal", medianMs: 40, p99Ms: 150 },
      takeOverAfterSeconds: 0,
      rowLockMs: 0,
      rowsPerItem: 1,
    });
    // Drafts are upgraded too, for browser data and imported files.
    expect(parseDraftDesign(version1).ok).toBe(true);
  });

  it("does not change the input, and leaves current and unknown versions alone", () => {
    const copy = JSON.parse(JSON.stringify(version1));
    migrateDesign(version1, DESIGN_SCHEMA_VERSION);
    expect(version1).toEqual(copy);
    const current = { schemaVersion: 2, nodes: [] };
    expect(migrateDesign(current, DESIGN_SCHEMA_VERSION)).toBe(current);
    expect(migrateDesign({ schemaVersion: 99 }, DESIGN_SCHEMA_VERSION)).toEqual({ schemaVersion: 99 });
    expect(migrateDesign("not a design", DESIGN_SCHEMA_VERSION)).toBe("not a design");
  });
});

describe("parseDesign with an API gateway", () => {
  const gateway = { id: "gateway", type: "api_gateway", rateLimitPerSecond: 500, burst: 50, overheadMs: 1 };
  const users = { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 0 };

  it("sits between users (or a CDN) and the load balancers or servers", () => {
    expect(canSendTo("clients", "api_gateway")).toBe(true);
    expect(canSendTo("cdn", "api_gateway")).toBe(true);
    expect(canSendTo("api_gateway", "server")).toBe(true);
    expect(canSendTo("api_gateway", "load_balancer")).toBe(true);
    expect(canSendTo("api_gateway", "database")).toBe(false);
    expect(canSendTo("server", "api_gateway")).toBe(false);
  });

  it("needs somewhere to send requests", () => {
    const design = {
      schemaVersion: 2,
      nodes: [users, gateway],
      edges: [{ from: "users", to: "gateway" }],
    };
    expect(errorsOf(design)).toEqual([expect.stringContaining('API gateway "gateway" must connect')]);
  });
});

describe("roundTripBetween", () => {
  it("gives the round trip between two places the same either way round", () => {
    // The figures the field descriptions and docs quote.
    expect(roundTripBetween("europe", "europe")).toBe(20);
    expect(roundTripBetween("europe", "north_america")).toBe(90);
    expect(roundTripBetween("north_america", "europe")).toBe(90);
    expect(roundTripBetween("asia", "north_america")).toBe(150);
    expect(roundTripBetween("europe", "asia")).toBe(170);
  });

  it("knows no round trip when either place is not set", () => {
    expect(roundTripBetween("none", "europe")).toBeUndefined();
    expect(roundTripBetween("asia", "none")).toBeUndefined();
  });
});

describe("nodePlaces", () => {
  const placed = (nodes: object[], edges: object[]) => {
    const result = parseDesign({ schemaVersion: 2, nodes, edges });
    if (!result.ok) throw new Error(result.errors.join("\n"));
    return nodePlaces(result.design);
  };
  const users = { id: "users", type: "clients", requestsPerSecond: 10, writeShare: 0, location: "asia" };
  const database = (location?: string) => ({
    id: "db",
    type: "database",
    cores: 2,
    maxConnections: 10,
    readTime: { kind: "constant", ms: 1 },
    writeTime: { kind: "constant", ms: 1 },
    ...(location ? { location } : {}),
  });

  it("puts components in the place of what sends to them, unless they have their own", () => {
    const places = placed(
      [
        users,
        { id: "lb", type: "load_balancer", location: "europe" },
        server("app"),
        database("north_america"),
      ],
      [
        { from: "users", to: "lb" },
        { from: "lb", to: "app" },
        { from: "app", to: "db" },
      ],
    );
    expect(places.get("app")).toBe("europe");
    expect(places.get("db")).toBe("north_america");
    // The users' place is where they are, not where anything runs.
    expect(places.get("users")).toBe("none");
  });

  it("gives no place to a component reached from two different places", () => {
    const places = placed(
      [
        users,
        { id: "lb", type: "load_balancer" },
        { ...server("eu"), location: "europe" },
        { ...server("na"), location: "north_america" },
        database(),
      ],
      [
        { from: "users", to: "lb" },
        { from: "lb", to: "eu" },
        { from: "lb", to: "na" },
        { from: "eu", to: "db" },
        { from: "na", to: "db" },
      ],
    );
    expect(places.get("lb")).toBe("none");
    expect(places.get("db")).toBe("none");
  });
});

describe("copies of a database", () => {
  const db = (id: string, extra: object = {}) => ({
    id,
    type: "database",
    cores: 2,
    maxConnections: 10,
    readTime: { kind: "constant", ms: 1 },
    writeTime: { kind: "constant", ms: 1 },
    ...extra,
  });
  const withCopies = (databases: object[], copies: [string, string][]) => ({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 10, writeShare: 0 },
      server("app"),
      ...databases,
    ],
    edges: [
      { from: "users", to: "app" },
      { from: "app", to: "copy" },
      ...copies.map(([from, to]) => ({ from, to })),
    ],
  });

  it("lets a database copy another, in a place of its own", () => {
    const result = parseDesign(
      withCopies(
        [db("main", { location: "north_america" }), db("copy", { location: "europe" })],
        [["main", "copy"]],
      ),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(nodePlaces(result.design).get("copy")).toBe("europe");
  });

  it("takes a copy's place from what uses it, not from the database it copies", () => {
    const result = parseDesign(
      withCopies([db("main", { location: "north_america" }), db("copy")], [["main", "copy"]]),
    );
    if (!result.ok) throw new Error(result.errors.join("\n"));
    expect(nodePlaces(result.design).get("copy")).toBe("none");
  });

  it("refuses a copy of two databases, a copy with replicas, and copies of a sharded database", () => {
    expect(
      errorsOf(
        withCopies(
          [db("a"), db("b"), db("copy")],
          [
            ["a", "copy"],
            ["b", "copy"],
          ],
        ),
      ),
    ).toEqual([expect.stringContaining('"copy" can be a copy of only one database')]);
    expect(errorsOf(withCopies([db("main"), db("copy", { readReplicas: 1 })], [["main", "copy"]]))).toEqual([
      expect.stringContaining('"copy" is a copy of another'),
    ]);
    expect(errorsOf(withCopies([db("main", { shards: 2 }), db("copy")], [["main", "copy"]]))).toEqual([
      expect.stringContaining('"main" is sharded'),
    ]);
  });

  it("refuses other copies of a database whose copy can take over", () => {
    const copies = (takeOver: number) =>
      parseDesign(
        withCopies(
          [db("main"), db("copy", { takeOverAfterSeconds: takeOver }), db("b")],
          [
            ["main", "copy"],
            ["main", "b"],
          ],
        ),
      );
    expect(copies(0).ok).toBe(true);
    const refused = copies(30);
    expect(refused.ok ? [] : refused.errors).toEqual([
      expect.stringContaining('"main" has a copy that can take over'),
    ]);
  });
});

describe("copies a read or write needs", () => {
  it.each([
    ["one", 3, 1],
    ["quorum", 1, 1],
    ["quorum", 2, 2],
    ["quorum", 3, 2],
    ["quorum", 5, 3],
    ["all", 5, 5],
  ] as const)("%s of %i copies is %i", (consistency, copies, needed) => {
    expect(copiesNeeded(consistency, copies)).toBe(needed);
  });
});
