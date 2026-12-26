import { checkDesign } from "@sdi/engine";
import { type Design, type Problem, problemPhase, unreachedNodes } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { PROBLEMS } from "./index";

const problemOf = (id: string) => PROBLEMS.find((problem) => problem.id === id)!;

/** The targets, by metric and users, that a design misses in any of the problem's scenarios. */
function missed(problem: Problem, design: Design): string[] {
  const { scenarios } = checkDesign(design, {
    scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
    seeds: problem.seeds,
    targets: problem.targets,
  });
  const names = scenarios.flatMap(({ targets }) =>
    targets
      .filter(({ met }) => !met)
      .map(({ metric, clients }) => (clients ? `${metric} ${clients}` : metric)),
  );
  return [...new Set(names)];
}

/** A design with these settings changed, by node; `undefined` removes the node and its connections. */
function changed(design: Design, changes: Record<string, object | undefined>): Design {
  const gone = (id: string) => id in changes && changes[id] === undefined;
  return {
    ...design,
    nodes: design.nodes
      .filter(({ id }) => !gone(id))
      .map((node) => ({ ...node, ...changes[node.id] })) as Design["nodes"],
    edges: design.edges.filter(({ from, to }) => !gone(from) && !gone(to)),
  };
}

const solutionOf = (problem: Problem) => problem.referenceSolutions[0]!;

describe("found-47-lost-at-two", () => {
  const problem = problemOf("found-47-lost-at-two");

  it("is not passed by slowing the replayer down alone, however far", () => {
    for (const cores of [2, 4, 6, 8]) {
      const design = changed(solutionOf(problem), { cache: undefined, replayer: { cores } });
      expect(missed(problem, design), `${cores} cores`).toContain("jobWaitMs");
    }
  });

  it("is not passed by a cache with the hurried replayer", () => {
    expect(missed(problem, changed(solutionOf(problem), { replayer: { cores: 64 } }))).toContain(
      "latencyP99Ms",
    );
  });

  it("needs a copy that takes over soon in the second phase", () => {
    const second = problemPhase(problem, 1);
    for (const takeOverAfterSeconds of [0, 30])
      expect(missed(second, changed(solutionOf(second), { standby: { takeOverAfterSeconds } }))).toEqual([
        "errorRate",
      ]);
  });
});

describe("found-48-codes-and-campaigns", () => {
  const problem = problemOf("found-48-codes-and-campaigns");

  it("is not passed by sending faster than the provider accepts", () => {
    expect(missed(problem, changed(problem.startingDesign, { sender: { cores: 100 } }))).toEqual([
      "jobErrorRate",
    ]);
  });

  it("is not passed by a second queue that shares the sender", () => {
    const solution = changed(solutionOf(problem), { "code-sender": undefined });
    const shared = { ...solution, edges: [...solution.edges, { from: "codes", to: "sender" }] };
    expect(missed(problem, shared)).toContain("jobWaitMs logins");
  });
});

describe("found-49-cars-on-the-map", () => {
  const problem = problemOf("found-49-cars-on-the-map");

  it("is not passed by a database large enough for both, which costs too much", () => {
    expect(missed(problem, changed(problem.startingDesign, { db: { cores: 16 } }))).toEqual(["monthlyCost"]);
  });

  it("is not passed by three copies of every position", () => {
    expect(missed(problem, changed(solutionOf(problem), { positions: { copies: 3 } }))).toContain(
      "errorRate",
    );
  });
});

describe("found-50-uploads-and-views", () => {
  const problem = problemOf("found-50-uploads-and-views");

  it.each([
    ["a CDN with room for a quarter of the videos", { cdn: { capacityItems: 5000 } }, "latencyP99Ms"],
    ["workers for a normal hour only", { transcoder: { cores: 10 } }, "jobWaitMs"],
    ["workers that keep up with the peak", { transcoder: { cores: 32 } }, "monthlyCost"],
  ])("is not passed with %s", (_, changes, target) => {
    expect(missed(problem, changed(solutionOf(problem), changes))).toEqual([target]);
  });

  it("is not passed by viewers who go to the storage directly", () => {
    const solution = changed(solutionOf(problem), { cdn: undefined });
    const direct = { ...solution, edges: [...solution.edges, { from: "viewers", to: "videos" }] };
    expect(missed(problem, direct)).toEqual(["latencyP99Ms"]);
  });
});

describe("found-51-files-through-the-front-door", () => {
  const problem = problemOf("found-51-files-through-the-front-door");

  it("is not passed by larger upload servers, which cost too much", () => {
    const larger = Object.fromEntries([1, 2, 3, 4].map((n) => [`upload-${n}`, { cores: 8 }]));
    expect(missed(problem, changed(problem.startingDesign, larger))).toEqual(["monthlyCost"]);
  });
});

describe("found-52-the-cache-came-back-empty", () => {
  const problem = problemOf("found-52-the-cache-came-back-empty");

  it.each([
    ["one fetch for each missing item", { cache: { onMiss: "first_request_fetches" } }],
    ["a single read replica, which takes over all the reads", { db: { readReplicas: 1 } }],
    ["fewer connections", { db: { maxConnections: 20 } }],
  ])("is not passed with %s", (_, changes) => {
    expect(missed(problem, changed(problem.startingDesign, changes))).toContain("errorRate");
  });
});

describe("found-53-feeds-ready-to-read", () => {
  const problem = problemOf("found-53-feeds-ready-to-read");

  it("is not passed by more copies or cores for gathering feeds", () => {
    for (const db of [{ readReplicas: 2 }, { cores: 24 }])
      expect(missed(problem, changed(problem.startingDesign, { db }))).toContain("monthlyCost");
  });

  it("does not accept feeds that nobody writes to", () => {
    const solution = solutionOf(problem);
    const edges = solution.edges.filter(({ from, to }) => !(from === "feed-builder" && to === "feeds"));
    for (const elsewhere of [[], [{ from: "feed-builder", to: "db" }]])
      expect(unreachedNodes(problem, { ...solution, edges: [...edges, ...elsewhere] })).toEqual([
        "feeds: is read, but nothing is ever written to it; connect what fills it",
      ]);
  });

  it("is not passed by too few workers for the busy moment", () => {
    expect(missed(problem, changed(solutionOf(problem), { "feed-builder": { cores: 2 } }))).toContain(
      "jobWaitMs",
    );
  });
});
