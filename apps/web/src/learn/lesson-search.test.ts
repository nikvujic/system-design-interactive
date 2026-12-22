import { describe, expect, it } from "vitest";
import { searchLessons, searchProblems } from "./lesson-search";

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
const ids = (query: string) => searchLessons(LESSONS, query).map((match) => match.item.id);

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

  it("puts a title match first, then a topic, then a mention in a step, with the step named", () => {
    const lessons = [
      lesson("mentions", "Backpressure", "Slowing callers.", ["load"], ["Unlike a queue."]),
      lesson("topic", "Background work", "Jobs that wait in a queue.", ["workers"]),
      lesson("title", "Queue basics", "Waiting in line.", ["load"]),
    ];
    expect(searchLessons(lessons, "queue").map(({ item, found, step }) => [item.id, found, step])).toEqual([
      ["title", "title", undefined],
      ["topic", "topic", undefined],
      ["mentions", "text", "Step"],
    ]);
  });
});

describe("searchProblems", () => {
  const PROBLEMS = [
    { title: "Plan for the peak", concepts: ["peak-traffic"], story: "Lunch doubles the orders." },
    { title: "One hot shard", concepts: ["hot-keys"], story: "One product is everywhere." },
  ];
  const titles = (query: string) => searchProblems(PROBLEMS, query).map((match) => match.item.title);

  it("matches titles, concepts and stories, and lists every problem for an empty query", () => {
    expect(titles("")).toHaveLength(2);
    expect(titles("hot keys")).toEqual(["One hot shard"]);
    expect(titles("hot-keys")).toEqual(["One hot shard"]);
    // A hyphen typed on the way to a longer term, or twice, changes nothing.
    expect(titles("shard-")).toEqual(["One hot shard"]);
    expect(titles("hot--keys")).toEqual(["One hot shard"]);
    // Both words are in the story, but not together.
    expect(titles("product-one")).toEqual([]);
    expect(titles("LUNCH peak")).toEqual(["Plan for the peak"]);
    expect(titles("lunch shard")).toEqual([]);
  });
});
