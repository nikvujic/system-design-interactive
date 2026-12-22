import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../examples";
import { ownTargetsProblem } from "./own-targets";
import { runCheck } from "./result";

describe("ownTargetsProblem", () => {
  const twoServers = EXAMPLES.find((example) => example.file === "two-servers.json")!.design;

  it("is undefined for a design without targets", () => {
    expect(ownTargetsProblem(twoServers)).toBeUndefined();
  });

  it("checks a design against its own targets at its own traffic", () => {
    // Two servers about 60% busy at 2,000 requests a second: no errors, and a p99 of a few milliseconds.
    const easy = ownTargetsProblem({ ...twoServers, targets: [{ metric: "errorRate", max: 0.01 }] })!;
    const outcome = runCheck(easy, twoServers);
    expect(outcome.kind === "checked" && outcome.result.passed).toBe(true);
    const hard = ownTargetsProblem({ ...twoServers, targets: [{ metric: "latencyP99Ms", max: 1 }] })!;
    const missed = runCheck(hard, twoServers);
    expect(missed.kind === "checked" && missed.result.passed).toBe(false);
  });
});
