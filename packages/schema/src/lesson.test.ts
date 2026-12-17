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

  it("accepts a question step and refuses one with no correct option or with a task too", () => {
    const question = {
      prompt: "Which is faster to write to?",
      options: [
        { text: "An LSM tree", correct: true, explanation: "It appends." },
        { text: "A B-tree", correct: false, explanation: "It updates pages in place." },
      ],
    };
    const step = { title: "Ask", body: "Text.", question };
    expect(LessonSchema.safeParse({ ...lesson, steps: [step] }).success).toBe(true);
    const noneCorrect = { ...question, options: question.options.map((o) => ({ ...o, correct: false })) };
    expect(LessonSchema.safeParse({ ...lesson, steps: [{ ...step, question: noneCorrect }] }).success).toBe(
      false,
    );
    const task = { instruction: "Run it.", done: { kind: "runFor", seconds: 1 }, feedback: "Done." };
    expect(LessonSchema.safeParse({ ...lesson, steps: [{ ...step, task }] }).success).toBe(false);
  });

  it("rejects a lesson without steps or with a level out of range", () => {
    expect(LessonSchema.safeParse({ ...lesson, steps: [] }).success).toBe(false);
    expect(LessonSchema.safeParse({ ...lesson, level: 11 }).success).toBe(false);
  });
});
