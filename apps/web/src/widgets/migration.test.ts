import { describe, expect, it } from "vitest";
import { hadProblems, playMigration } from "./migration";

describe("playMigration", () => {
  it("breaks the old version as soon as a column is renamed in one step", () => {
    const steps = playMigration("renameInPlace");
    expect(steps[1]!.problems).toEqual(["v1 fails: it uses name, which is not in the table."]);
    // Halfway through the deploy, the servers still on v1 keep failing.
    expect(steps[2]!.running).toEqual(["v1", "v4"]);
    expect(steps[2]!.problems).toHaveLength(1);
    expect(steps.at(-1)!.problems).toEqual([]);
  });

  it("keeps every running version working at every step with expand, migrate and contract", () => {
    const steps = playMigration("expandContract");
    expect(hadProblems(steps)).toBe(false);
    expect(steps.at(-1)).toMatchObject({ columns: ["display_name"], running: ["v4"] });
  });

  it("shows blank names when the new column is read before it was backfilled", () => {
    const steps = playMigration("noBackfill");
    const firstProblem = steps.find((step) => step.problems.length > 0)!;
    expect(firstProblem.running).toContain("v3");
    expect(firstProblem.problems[0]).toMatch(/^v3 shows blank or old names/);
  });

  it("misses rows saved after an early backfill while v1, which writes only the old column, still runs", () => {
    const steps = playMigration("earlyBackfill");
    expect(hadProblems(steps)).toBe(true);
    // Nothing reads display_name until v3, so the gap only shows then.
    const firstProblem = steps.find((step) => step.problems.length > 0)!;
    expect(firstProblem.running).toContain("v3");
  });
});
