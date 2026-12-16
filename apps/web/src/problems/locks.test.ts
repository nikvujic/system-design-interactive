import { PROBLEMS } from "@sdi/content";
import { describe, expect, it } from "vitest";
import { isSettingLocked, keepsLocks, nodeLock } from "./locks";

const databaseProblem = PROBLEMS.find((problem) => problem.id === "found-05-database")!;

describe("locks", () => {
  it("tells a whole locked node from one with some locked settings", () => {
    expect(nodeLock(databaseProblem, "users")).toBe("node");
    expect(nodeLock(databaseProblem, "db")).toEqual(["cores"]);
    expect(nodeLock(databaseProblem, "api-1")).toBeUndefined();
    expect(nodeLock(undefined, "users")).toBeUndefined();
  });

  it("locks every setting of a locked node, and only the listed settings otherwise", () => {
    expect(isSettingLocked(databaseProblem, "users", "requestsPerSecond")).toBe(true);
    expect(isSettingLocked(databaseProblem, "db", "cores")).toBe(true);
    expect(isSettingLocked(databaseProblem, "db", "readReplicas")).toBe(false);
  });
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
