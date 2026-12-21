import { LESSONS, PROBLEMS } from "@sdi/content";
import { problemPhase, ruleViolations, workSettings } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { useDesignStore } from "../design/design-store";
import { isSettingLocked, keepsLocks, keepsName, nodeLock } from "./locks";

const databaseProblem = PROBLEMS.find((problem) => problem.id === "found-05-database")!;

describe("locks", () => {
  it("tells a whole locked node from one with some locked settings", () => {
    expect(nodeLock(databaseProblem, "users")).toBe("node");
    expect(nodeLock(databaseProblem, "db")).toEqual(["cores"]);
    expect(nodeLock(databaseProblem, "api-1")).toBeUndefined();
    expect(nodeLock(undefined, "users")).toBeUndefined();
  });

  it("locks every setting of a locked node, and only the listed settings otherwise", () => {
    expect(isSettingLocked(databaseProblem, { id: "users", type: "clients" }, "requestsPerSecond")).toBe(
      true,
    );
    expect(isSettingLocked(databaseProblem, { id: "db", type: "database" }, "cores")).toBe(true);
    expect(isSettingLocked(databaseProblem, { id: "db", type: "database" }, "readReplicas")).toBe(false);
  });
});

describe("how long work takes", () => {
  it("is fixed on every component in a problem, also one the learner adds, and free elsewhere", () => {
    expect(isSettingLocked(databaseProblem, { id: "api-1", type: "server" }, "serviceTime")).toBe(true);
    expect(isSettingLocked(databaseProblem, { id: "server-1", type: "server" }, "serviceTime")).toBe(true);
    expect(isSettingLocked(databaseProblem, { id: "server-1", type: "server" }, "cores")).toBe(false);
    expect(isSettingLocked(undefined, { id: "server-1", type: "server" }, "serviceTime")).toBe(false);
  });

  it("fixes where the users are, which decides how far they travel, but not where a region runs", () => {
    const shortLinks = PROBLEMS.find((problem) => problem.id === "found-17-short-links")!;
    expect(isSettingLocked(shortLinks, { id: "users", type: "clients" }, "location")).toBe(true);
    expect(isSettingLocked(shortLinks, { id: "lb", type: "load_balancer" }, "location")).toBe(false);
    // Placing the users next to the servers would replace their fixed 100 ms with 20 ms.
    const nearby = {
      ...shortLinks.startingDesign,
      nodes: shortLinks.startingDesign.nodes.map((node) =>
        node.type === "clients" || node.type === "load_balancer"
          ? { ...node, location: "europe" as const }
          : node,
      ),
    };
    expect(ruleViolations(shortLinks, nearby)).toEqual([expect.stringContaining("users")]);
  });

  it.each(PROBLEMS.map((problem) => [problem.id, problem] as const))(
    "lets components be added in %s, in every phase",
    (_id, problem) => {
      const store = useDesignStore.getState();
      for (let phase = 0; phase <= problem.phases.length; phase++) {
        for (const kind of problem.unlockedComponents) {
          // Added in an earlier phase, a component stays in the design for the later ones.
          const added = workSettings(problemPhase(problem, phase), kind);
          for (let later = phase; later <= problem.phases.length; later++) {
            const phased = problemPhase(problem, later);
            store.setDesign(phased.startingDesign);
            store.addNode(kind, undefined, added);
            expect(ruleViolations(phased, useDesignStore.getState().design)).toEqual([]);
          }
        }
      }
    },
  );
});

describe("keepsLocks", () => {
  const db = databaseProblem.startingDesign.nodes.find((node) => node.id === "db")!;

  it("allows changing unlocked settings and moving the node", () => {
    expect(keepsLocks(databaseProblem, db, { ...db, position: { x: 1, y: 1 } })).toBe(true);
    if (db.type !== "database") throw new Error("db is a database");
    expect(keepsLocks(databaseProblem, db, { ...db, readReplicas: 3 })).toBe(true);
  });

  it("refuses a change to a locked setting", () => {
    if (db.type !== "database") throw new Error("db is a database");
    expect(keepsLocks(databaseProblem, db, { ...db, cores: 8 })).toBe(false);
  });
});

describe("keepsName", () => {
  const lesson = LESSONS.find((l) => l.steps.some((step) => step.task?.example))!;

  it("keeps the names of components that come with a problem", () => {
    expect(keepsName(databaseProblem, "api-1")).toBe(true);
    expect(keepsName(databaseProblem, "server-1")).toBe(false);
  });

  it("keeps the names in a lesson's designs, including its examples", () => {
    for (const node of lesson.startingDesign.nodes) expect(keepsName(lesson, node.id)).toBe(true);
    const example = lesson.steps.find((step) => step.task?.example)!.task!.example!;
    for (const node of example.nodes) expect(keepsName(lesson, node.id)).toBe(true);
    expect(keepsName(lesson, "my-own-server")).toBe(false);
  });

  it("keeps no names in the sandbox", () => {
    expect(keepsName(undefined, "api-1")).toBe(false);
  });
});
