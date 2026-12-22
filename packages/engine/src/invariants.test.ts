/**
 * What must hold for any design: the same seed gives the same results, and no request is lost or counted
 * twice. Clients draw from a random stream of their own, so the same clients with the same seed send the same
 * requests whatever stands behind them; once traffic has stopped and everything has drained, very different
 * systems must have finished exactly as many.
 */
import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { runDesign } from "./run-design";

function design(nodes: object[], edges: [string, string][], clients: object = {}): Design {
  const parsed = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 800, dataItems: 1_000, writeShare: 0.2, ...clients },
      ...nodes,
    ],
    edges: edges.map(([from, to]) => ({ from, to })),
  });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.design;
}

const slowTail = (medianMs: number) => ({ kind: "lognormal", medianMs, p99Ms: medianMs * 4 });
const server = (id: string, cores: number, queueCapacity = 50) => ({
  id,
  type: "server",
  cores,
  queueCapacity,
  serviceTime: slowTail(4),
});
const database = {
  id: "db",
  type: "database",
  cores: 2,
  maxConnections: 20,
  readTime: slowTail(3),
  writeTime: slowTail(5),
};

describe("any system", () => {
  // Twenty seconds of traffic, then twenty to finish or fail what is still open.
  const run = (tested: Design, seed: number, down?: string) =>
    runDesign(tested, {
      durationSeconds: 40,
      seed,
      traffic: [{ atSeconds: 20, requestsPerSecond: 0, rampSeconds: 0 }],
      outages: down ? [{ node: down, atSeconds: 5, durationSeconds: 5 }] : [],
    });
  const finished = ({ requests }: ReturnType<typeof runDesign>) => requests.completed + requests.rejected;
  const roomy = design([server("api", 64, 10_000)], [["users", "api"]]);

  const systems: { name: string; tested: Design; outage?: string }[] = [
    { name: "a server with too much traffic", tested: design([server("api", 2)], [["users", "api"]]) },
    {
      name: "a server that crashes behind a load balancer",
      tested: design(
        [{ id: "lb", type: "load_balancer", algorithm: "round_robin" }, server("a", 3), server("b", 3)],
        [
          ["users", "lb"],
          ["lb", "a"],
          ["lb", "b"],
        ],
      ),
      outage: "a",
    },
    {
      name: "a cache in front of a database that runs out of connections",
      tested: design(
        [
          server("api", 8),
          { id: "cache", type: "cache", capacityItems: 100, maxConnections: 100, lookupTime: slowTail(0.5) },
          database,
        ],
        [
          ["users", "api"],
          ["api", "cache"],
          ["api", "db"],
        ],
      ),
    },
    {
      name: "a database that goes down",
      tested: design(
        [server("api", 8), database],
        [
          ["users", "api"],
          ["api", "db"],
        ],
      ),
      outage: "db",
    },
    {
      name: "clients that give up and retry",
      tested: design([server("api", 2, 200)], [["users", "api"]], { timeoutMs: 100, retries: 2 }),
    },
  ];
  for (const { name, tested, outage } of systems) {
    it(`finishes every request exactly once: ${name}`, () => {
      for (const seed of [1, 2, 3]) {
        const result = run(tested, seed, outage);
        expect(result.requests.rejected).toBeGreaterThan(0);
        expect(finished(result)).toBe(finished(run(roomy, seed)));
      }
    });

    it(`gives the same results for the same seed, and others for another: ${name}`, () => {
      expect(run(tested, 1, outage)).toEqual(run(tested, 1, outage));
      expect(run(tested, 1, outage)).not.toEqual(run(tested, 2, outage));
    });
  }
});
