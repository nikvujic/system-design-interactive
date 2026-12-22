import { PROBLEMS } from "@sdi/content";
import type { CheckResult } from "@sdi/engine";
import { describe, expect, it } from "vitest";
import { describeBottleneck, resultHeadline, runCheck } from "./result";

const scenario = (name: string, met: { latency: boolean; errors: boolean }) => ({
  name,
  passed: met.latency && met.errors,
  targets: [
    { metric: "latencyP99Ms" as const, max: 20, value: met.latency ? 10 : 40, met: met.latency },
    { metric: "errorRate" as const, max: 0.001, value: met.errors ? 0 : 0.02, met: met.errors },
  ],
});

const result = (...scenarios: ReturnType<typeof scenario>[]): CheckResult => ({
  passed: scenarios.every((s) => s.passed),
  scenarios,
});

describe("resultHeadline", () => {
  it("says so when everything passed", () => {
    expect(resultHeadline(result(scenario("Today's traffic", { latency: true, errors: true })))).toBe(
      "Every target met in every scenario",
    );
  });

  it("names the missed targets and the scenarios they missed in", () => {
    const headline = resultHeadline(
      result(
        scenario("Today's traffic", { latency: true, errors: true }),
        scenario("10% more traffic", { latency: false, errors: true }),
      ),
    );
    expect(headline).toBe("Latency p99 misses its target in 10% more traffic");
  });

  it("joins several missed targets and says when every scenario failed", () => {
    const headline = resultHeadline(
      result(
        scenario("Today's traffic", { latency: false, errors: false }),
        scenario("10% more traffic", { latency: false, errors: true }),
      ),
    );
    expect(headline).toBe("Latency p99 and Error rate miss their targets in every scenario");
  });
});

describe("describeBottleneck", () => {
  it("explains each kind of bottleneck with the node and how busy it was", () => {
    expect(describeBottleneck({ nodeId: "db", kind: "rejecting", utilization: 0.995, rejected: 300 })).toBe(
      "db turned requests away (100% busy): it had no room left for them, so they failed.",
    );
    expect(
      describeBottleneck({ nodeId: "api-1", kind: "saturated", utilization: 0.93, rejected: 0 }),
    ).toContain("api-1 was 93% busy");
    expect(describeBottleneck({ nodeId: "api-1", kind: "crashed", utilization: 0.4, rejected: 0 })).toBe(
      "api-1 went down, or one of its machines did, and requests that needed it failed.",
    );
  });

  it("tells a wait for late events that is too short from one that is too long", () => {
    const counter = { nodeId: "counter", utilization: 0, rejected: 0 };
    expect(describeBottleneck({ ...counter, kind: "closes_early" })).toContain("before many late events");
    expect(describeBottleneck({ ...counter, kind: "closes_late" })).toContain(
      "longer than its results may take",
    );
  });

  it("says when a schedule leaves work waiting too long", () => {
    expect(
      describeBottleneck({ nodeId: "loader", kind: "starts_rarely", utilization: 0, rejected: 0 }),
    ).toContain("loader's schedule leaves work waiting");
  });

  it("leaves out how busy a node was when it has no cores, such as a gateway refusing over its limit", () => {
    expect(describeBottleneck({ nodeId: "gateway", kind: "rejecting", utilization: 0, rejected: 500 })).toBe(
      "gateway turned requests away, so they failed.",
    );
  });
});

describe("runCheck", () => {
  const problem = PROBLEMS[0]!;

  it("fails the starting design and names the bottleneck", () => {
    const outcome = runCheck(problem, problem.startingDesign);
    expect(outcome.kind).toBe("checked");
    if (outcome.kind !== "checked") return;
    expect(outcome.result.passed).toBe(false);
    expect(outcome.result.scenarios[0]?.bottleneck?.nodeId).toBe("api");
  });

  it("passes a reference solution", () => {
    const outcome = runCheck(problem, problem.referenceSolutions[0]!);
    expect(outcome).toMatchObject({ kind: "checked", result: { passed: true } });
  });

  it("reports broken rules before running anything", () => {
    const design = {
      ...problem.startingDesign,
      nodes: problem.startingDesign.nodes.filter((node) => node.id !== "users"),
    };
    expect(runCheck(problem, design)).toEqual({
      kind: "rules",
      violations: ["users: is set by the problem and cannot be removed"],
    });
  });

  it("reports a component the problem sets that requests never reach", () => {
    const withDatabase = PROBLEMS.find((p) => p.locks.some((lock) => lock.node === "db"))!;
    const design = {
      ...withDatabase.startingDesign,
      edges: withDatabase.startingDesign.edges.filter((edge) => edge.to !== "db"),
    };
    expect(runCheck(withDatabase, design)).toEqual({
      kind: "rules",
      violations: ["db: is set by the problem, so requests must reach it; connect it into the design"],
    });
  });
});
