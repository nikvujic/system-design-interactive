import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../examples";
import { connectionCarries } from "./ConnectionInspector";

describe("connectionCarries", () => {
  const withCache = EXAMPLES.find((example) => example.file === "database-with-cache.json")!.design;
  const edge = (from: string, to: string) => ({ from, to });

  it("names what travels along each kind of connection", () => {
    expect(connectionCarries(withCache, edge("users", "lb"))).toMatch(/^Requests/);
    expect(connectionCarries(withCache, edge("api-1", "db"))).toMatch(/^Queries/);
    expect(connectionCarries(withCache, edge("api-1", "cache"))).toMatch(/^Lookups/);
  });

  it("tells events in a stream from jobs in a queue", () => {
    const stream = EXAMPLES.find((example) => example.file === "event-stream.json")!.design;
    const jobs = EXAMPLES.find((example) => example.file === "background-jobs.json")!.design;
    expect(connectionCarries(stream, edge("api", "orders"))).toMatch(/^Events/);
    expect(connectionCarries(stream, edge("orders", "reader-1"))).toMatch(/^Events read/);
    expect(connectionCarries(jobs, edge("jobs", "worker-1"))).toMatch(/^Jobs taken/);
  });
});
