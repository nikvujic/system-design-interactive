import { describe, expect, it } from "vitest";
import { ConditionSchema, LessonSchema } from "./lesson";

const design = { schemaVersion: 2, nodes: [], edges: [] };

describe("ConditionSchema", () => {
  it("accepts nested conditions", () => {
    const condition = {
      kind: "all",
      conditions: [
        { kind: "node", type: "server", min: 2 },
        { kind: "all", conditions: [{ kind: "metric", metric: "errorRate", below: 0.001 }] },
      ],
    };
    expect(ConditionSchema.safeParse(condition).success).toBe(true);
  });

  it("rejects unknown kinds, component types and metrics", () => {
    expect(ConditionSchema.safeParse({ kind: "magic" }).success).toBe(false);
    expect(ConditionSchema.safeParse({ kind: "node", type: "mainframe" }).success).toBe(false);
    expect(ConditionSchema.safeParse({ kind: "metric", metric: "happiness" }).success).toBe(false);
    expect(ConditionSchema.safeParse({ kind: "all", conditions: [] }).success).toBe(false);
  });
});

describe("LessonSchema", () => {
  const lesson = {
    id: "lesson-x",
    title: "A lesson",
    level: 1,
    summary: "What it teaches.",
    concepts: ["capacity"],
    startingDesign: design,
    steps: [{ title: "Read this", body: "Text." }],
  };

  it("accepts a lesson whose steps have no tasks", () => {
    expect(LessonSchema.safeParse(lesson).success).toBe(true);
  });

  it("rejects a lesson without steps or with a level out of range", () => {
    expect(LessonSchema.safeParse({ ...lesson, steps: [] }).success).toBe(false);
    expect(LessonSchema.safeParse({ ...lesson, level: 11 }).success).toBe(false);
  });
});
