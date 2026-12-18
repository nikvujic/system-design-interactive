import { describe, expect, it } from "vitest";
import { searchLessons } from "./lesson-search";

const lesson = (id: string, title: string, summary: string, concepts: string[], steps: string[] = []) => ({
  id,
  title,
  summary,
  concepts,
  steps: steps.map((body) => ({ title: "Step", body })),
});
const LESSONS = [
  lesson("caching", "Caching", "Keeping popular data close.", ["cache-aside", "hit-rate"]),
  lesson("quorums", "Quorums: when replicas agree", "Why R + W > N works.", ["leaderless-replication"]),
  lesson(
    "retries",
    "Retries without a storm",
    "Backoff and jitter.",
    ["retries"],
    ["A retried payment needs an [[idempotency|idempotency key]]."],
  ),
];
const ids = (query: string) => searchLessons(LESSONS, query).map((l) => l.id);

describe("searchLessons", () => {
  it("lists every lesson, in order, for an empty query", () => {
    expect(ids("  ")).toEqual(["caching", "quorums", "retries"]);
  });

  it("matches titles, summaries and concepts, ignoring case", () => {
    expect(ids("QUORUM")).toEqual(["quorums"]);
    expect(ids("popular")).toEqual(["caching"]);
    expect(ids("hit rate")).toEqual(["caching"]);
  });

  it("finds a lesson by a term its steps explain", () => {
    expect(ids("idempotency")).toEqual(["retries"]);
  });

  it("needs every word to appear", () => {
    expect(ids("replicas storm")).toEqual([]);
  });
});
