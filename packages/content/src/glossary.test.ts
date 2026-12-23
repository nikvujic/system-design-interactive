import { describe, expect, it } from "vitest";
import { GLOSSARY, parseRichText, termsIn } from "./glossary";

describe("parseRichText", () => {
  it("splits text, terms and emphasis", () => {
    expect(parseRichText("The [[p99]] climbs when the **queue** fills.")).toEqual([
      { kind: "text", text: "The " },
      { kind: "term", id: "p99", text: "p99" },
      { kind: "text", text: " climbs when the " },
      { kind: "strong", text: "queue" },
      { kind: "text", text: " fills." },
    ]);
  });

  it("shows a term in other words when given, and its own name otherwise", () => {
    expect(parseRichText("[[readReplica|replicas]] and [[loadBalancer]]")).toEqual([
      { kind: "term", id: "readReplica", text: "replicas" },
      { kind: "text", text: " and " },
      { kind: "term", id: "loadBalancer", text: "load balancer" },
    ]);
  });

  it("finds a term inside emphasis", () => {
    expect(parseRichText("**A [[cache|copy]]** helps.")).toEqual([
      { kind: "strong", text: "A " },
      { kind: "term", id: "cache", text: "copy", strong: true },
      { kind: "text", text: " helps." },
    ]);
    expect(termsIn("**[[cache]]**")).toEqual(["cache"]);
  });

  it("leaves text without marks as it is", () => {
    expect(parseRichText("Plain words.")).toEqual([{ kind: "text", text: "Plain words." }]);
    expect(parseRichText("")).toEqual([]);
  });

  it("lists the terms a text refers to", () => {
    expect(termsIn("[[cache]] hits raise the [[hitRate|hit rate]]")).toEqual(["cache", "hitRate"]);
  });
});

describe("GLOSSARY", () => {
  it("defines every term in one or two full sentences", () => {
    for (const [id, entry] of Object.entries(GLOSSARY)) {
      expect(entry.definition, id).toMatch(/^[A-Z].*\.$/);
      const sentences = entry.definition.split(/[.!?](\s|$)/).filter((part) => part.trim().length > 0).length;
      expect(sentences, id).toBeLessThanOrEqual(2);
    }
  });
});
