import { PROBLEMS } from "@sdi/content";
import { describe, expect, it } from "vitest";
import { designFileText, readDesignFile } from "../design/files";
import { twoServers } from "../examples";
import { problemFileText, readProblemFile } from "./problem-files";

const problem = PROBLEMS[0]!;

describe("problem files", () => {
  it("reads back what it writes, under an id that cannot replace a problem of the app", () => {
    expect(readProblemFile(problemFileText(problem))).toEqual({
      ok: true,
      problem: { ...problem, id: `mine-${problem.id}` },
    });
    const own = { ...problem, id: "mine-abc" };
    expect(readProblemFile(problemFileText(own))).toEqual({ ok: true, problem: own });
  });

  it("points a design to the Sandbox and a problem to the Problems list", () => {
    expect(readProblemFile(designFileText(twoServers))).toMatchObject({
      ok: false,
      errors: [expect.stringMatching(/Sandbox/)],
    });
    expect(readDesignFile(problemFileText(problem))).toMatchObject({
      ok: false,
      errors: [expect.stringMatching(/Problems list/)],
    });
  });

  it("explains why a file is refused", () => {
    expect(readProblemFile("{ nope")).toMatchObject({
      ok: false,
      errors: [expect.stringMatching(/Not valid JSON/)],
    });
    expect(readProblemFile(JSON.stringify({ ...problem, targets: [] }))).toMatchObject({
      ok: false,
      errors: [expect.stringMatching(/^targets/)],
    });
  });
});
