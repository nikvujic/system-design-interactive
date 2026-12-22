import { PROBLEMS } from "@sdi/content";
import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import {
  draftFromProblem,
  emptyDraft,
  failureChoices,
  hasContent,
  type ProblemDraft,
  problemFromDraft,
  provenBy,
} from "./author-problem";
import { runCheck } from "./result";

/** Users calling `servers` servers of one core, 5 ms a request: each has room for 200 requests a second. */
function shop(servers: number): Design {
  const names = Array.from({ length: servers }, (_, i) => `api-${i + 1}`);
  const parsed = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 150, writeShare: 0 },
      ...(servers > 1 ? [{ id: "lb", type: "load_balancer" }] : []),
      ...names.map((id) => ({
        id,
        type: "server",
        cores: 1,
        queueCapacity: 100,
        serviceTime: { kind: "constant", ms: 5 },
      })),
    ],
    edges:
      servers > 1
        ? [{ from: "users", to: "lb" }, ...names.map((to) => ({ from: "lb", to }))]
        : [{ from: "users", to: "api-1" }],
  });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.design;
}

const draft = (changes: Partial<ProblemDraft> = {}): ProblemDraft => ({
  ...emptyDraft("mine-1"),
  title: "Lunch rush",
  story: "Orders triple at noon.",
  starting: shop(1),
  solution: shop(4),
  targets: [{ metric: "errorRate", max: 0.01 }],
  peak: 3,
  ...changes,
});
const built = (changes?: Partial<ProblemDraft>) => {
  const result = problemFromDraft(draft(changes));
  if (!result.ok) throw new Error(result.missing.join("\n"));
  return result.problem;
};

describe("problemFromDraft", () => {
  it("lists everything an empty draft still needs", () => {
    const result = problemFromDraft(emptyDraft("mine-1"));
    expect(result).toEqual({
      ok: false,
      missing: [
        "Give it a title",
        "Write the brief",
        "Choose a starting design",
        "Choose a solution",
        "Set at least one target",
      ],
    });
  });

  it("fixes the users and what the author keeps, and offers the components both designs use", () => {
    const problem = built({ keep: ["api-1"] });
    expect(problem.locks).toEqual([{ node: "users" }, { node: "api-1" }]);
    expect([...problem.unlockedComponents].sort()).toEqual(["load_balancer", "server"]);
    expect(built({ anyComponent: true }).unlockedComponents).toContain("cache");
  });

  it("plays the peak and the extra traffic at the users' own rate", () => {
    const problem = built({ extraTraffic: 20 });
    expect(problem.visibleScenario.events.map((e) => [e.atSeconds, e.requestsPerSecond])).toEqual([
      [25, 450],
      [45, 150],
    ]);
    expect(problem.hiddenScenarios).toHaveLength(1);
    expect(problem.hiddenScenarios[0]!.events.map((e) => [e.atSeconds, e.requestsPerSecond])).toEqual([
      [0, 180],
      [25, 540],
      [45, 180],
    ]);
  });

  it("makes a component that fails stay in the design, so removing it does not avoid the failure", () => {
    const problem = built({ failure: { node: "api-1" } });
    expect(problem.visibleScenario.outages).toMatchObject([{ node: "api-1", atSeconds: 25 }]);
    const without = runCheck(problem, {
      ...shop(4),
      nodes: shop(4).nodes.filter((n) => n.id !== "api-1"),
      edges: shop(4).edges.filter((e) => e.to !== "api-1"),
    });
    expect(without.kind).toBe("rules");
  });

  it("asks for a new choice when the component that fails is gone from the starting design", () => {
    expect(problemFromDraft(draft({ failure: { node: "old" } }))).toEqual({
      ok: false,
      missing: ['Choose what fails again: "old" is not in the starting design'],
    });
  });

  it("offers the components that can fail", () => {
    expect(failureChoices(shop(2))).toEqual(["api-1", "api-2"]);
  });
});

describe("draftFromProblem", () => {
  it("gives back what the author filled in", () => {
    const full = draft({
      hints: "Look at the server.\nAdd another.",
      debrief: "Four servers share the peak.",
      concepts: "load balancing, capacity",
      difficulty: 5,
      keep: ["api-1"],
      extraTraffic: 25,
      failure: { node: "api-1", slowerBy: 10 },
    });
    // Through JSON, as a problem file or the browser's storage holds it.
    const problem = JSON.parse(JSON.stringify(built(full)));
    expect(draftFromProblem(problem)).toEqual(full);
  });

  it("works for the plainest problem and for every component on offer", () => {
    for (const changes of [
      { peak: 1, extraTraffic: 0 },
      { anyComponent: true, failure: { node: "api-1" } },
    ]) {
      const again = draftFromProblem(built(changes));
      expect(again).toMatchObject({ ...changes, debrief: "" });
    }
  });

  it("keeps a peak that the largest possible rate cuts short", () => {
    const start = shop(1);
    const huge = {
      ...start,
      nodes: start.nodes.map((n) => (n.type === "clients" ? { ...n, requestsPerSecond: 200_000 } : n)),
    };
    expect(draftFromProblem(built({ starting: huge, peak: 10 }))).toMatchObject({ peak: 10 });
  });

  it("refuses a problem whose check is not among the form's choices", () => {
    expect(draftFromProblem(built({ peak: 4 }))).toBeUndefined();
    expect(draftFromProblem(built({ extraTraffic: 20 }))).toBeUndefined();
    expect(draftFromProblem(built({ failure: { node: "api-1", slowerBy: 5 } }))).toBeUndefined();
  });

  it("refuses a problem with parts the form would lose", () => {
    const problem = built();
    expect(draftFromProblem({ ...problem, guide: [{ title: "Look", body: "At it." }] })).toBeUndefined();
    expect(draftFromProblem({ ...problem, seeds: [9] })).toBeUndefined();
    expect(draftFromProblem(PROBLEMS[0]!)).toBeUndefined();
  });
});

describe("hasContent", () => {
  it("counts anything the author filled in", () => {
    expect(hasContent(emptyDraft("mine-1"))).toBe(false);
    expect(hasContent({ ...emptyDraft("mine-1"), hints: "Count the servers." })).toBe(true);
    expect(hasContent({ ...emptyDraft("mine-1"), targets: [{ metric: "errorRate", max: 0.01 }] })).toBe(true);
  });
});

describe("provenBy", () => {
  const verdict = (changes?: Partial<ProblemDraft>) => {
    const problem = built(changes);
    return provenBy(
      runCheck(problem, problem.startingDesign),
      runCheck(problem, problem.referenceSolutions[0]!),
    );
  };

  it("accepts a problem whose start misses a target and whose solution meets them all", () => {
    // 450 requests a second at the peak: one server has room for 200, four for 800.
    expect(verdict().proven).toBe(true);
  });

  it("accepts a start that is not connected yet, even to a component the problem sets", () => {
    const start = shop(1);
    expect(verdict({ starting: { ...start, edges: [] }, keep: ["api-1"] })).toMatchObject({ proven: true });
  });

  it("refuses one that is solved before it starts", () => {
    expect(verdict({ peak: 1 })).toMatchObject({ proven: false, start: { ok: false } });
  });

  it("refuses one whose solution fails, and says why", () => {
    const result = verdict({ solution: shop(2) });
    expect(result).toMatchObject({ proven: false, start: { ok: true }, solution: { ok: false } });
    expect(result.solution.text).toMatch(/error rate/i);
  });

  it("refuses a solution that changes the users", () => {
    const busier = shop(4);
    const solution = {
      ...busier,
      nodes: busier.nodes.map((n) => (n.type === "clients" ? { ...n, requestsPerSecond: 10 } : n)),
    };
    expect(verdict({ solution }).solution).toMatchObject({ ok: false, text: expect.stringMatching(/users/) });
  });
});
