import { readdirSync } from "node:fs";
import { join } from "node:path";
import { parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { EXAMPLES } from "./examples";

describe("EXAMPLES", () => {
  it("offers every example design in the repository", () => {
    const files = readdirSync(join(import.meta.dirname, "../../../examples")).filter((f) =>
      f.endsWith(".json"),
    );
    expect(EXAMPLES.map((example) => example.file).sort()).toEqual(files.sort());
  });

  it("holds designs that can run", () => {
    for (const { design } of EXAMPLES) expect(parseDesign(design).ok).toBe(true);
  });
});
