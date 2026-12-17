import { GLOSSARY } from "@sdi/content";
import { describe, expect, it } from "vitest";
import { searchGlossary } from "./glossary-search";

describe("searchGlossary", () => {
  it("lists every term alphabetically for an empty search", () => {
    const all = searchGlossary("");
    expect(all).toHaveLength(Object.keys(GLOSSARY).length);
    const terms = all.map((e) => e.term);
    expect(terms).toEqual([...terms].sort((a, b) => a.localeCompare(b)));
  });

  it("finds terms by name first, then by words in their definitions", () => {
    const results = searchGlossary("replica").map((e) => e.term);
    // "Stale read" mentions replicas only in its definition, so it comes after the names with "replica".
    expect(results).toContain("Read replica");
    expect(results.indexOf("Read replica")).toBeLessThan(results.indexOf("Stale read"));
  });

  it("needs every word of the search, in any case", () => {
    expect(searchGlossary("TOKEN bucket").map((e) => e.term)).toEqual(["Token bucket"]);
    expect(searchGlossary("zzz-no-such-word")).toEqual([]);
  });
});
