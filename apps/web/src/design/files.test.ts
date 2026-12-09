import { describe, expect, it } from "vitest";
import { twoServers } from "../examples";
import { designFileText, readDesignFile } from "./files";

describe("design files", () => {
  it("reads back what it writes", () => {
    expect(readDesignFile(designFileText(twoServers))).toEqual({ ok: true, design: twoServers });
  });

  it("accepts a design that cannot run yet", () => {
    const draft = { ...twoServers, edges: [] };
    expect(readDesignFile(JSON.stringify(draft)).ok).toBe(true);
  });

  it("explains why a file is refused", () => {
    expect(readDesignFile("{ nope")).toMatchObject({
      ok: false,
      errors: [expect.stringMatching(/Not valid JSON/)],
    });
    expect(readDesignFile(JSON.stringify({ schemaVersion: 99, nodes: [], edges: [] }))).toMatchObject({
      ok: false,
      errors: [expect.stringMatching(/^schemaVersion/)],
    });
  });
});
