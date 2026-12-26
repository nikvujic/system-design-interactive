import type { LessonMetrics } from "@sdi/content";
import type { Design, Step } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { twoServers } from "../examples";
import { currentStep, drawingOf, sceneFor } from "./use-lesson-step";

const ran: LessonMetrics = {
  timeSeconds: 10,
  errorRate: 0,
  requests: { completed: 1000, rejected: 0 },
  throughputPerSecond: 100,
  nodes: [],
};
const watch: Step = {
  title: "Watch",
  body: "Press play.",
  task: { instruction: "Run it.", done: { kind: "runFor", seconds: 5 }, feedback: "Good." },
};
const read: Step = { title: "Read", body: "Just text." };
const walkthrough = { id: "guide", steps: [watch, read], startingDesign: twoServers };

const ask: Step = {
  title: "Ask",
  body: "Which is it?",
  question: {
    prompt: "Pick one.",
    options: [
      { text: "Right", correct: true, explanation: "Yes." },
      { text: "Wrong", correct: false, explanation: "No." },
    ],
  },
};

describe("currentStep", () => {
  it("leaves a question undone until a correct answer is recorded", () => {
    const quiz = { id: "quiz", steps: [ask], startingDesign: twoServers };
    expect(currentStep(quiz, { step: 0, reached: 0, done: [] }, twoServers, ran)).toMatchObject({
      done: false,
    });
    expect(currentStep(quiz, { step: 0, reached: 0, done: [0] }, twoServers, ran)).toMatchObject({
      done: true,
    });
  });

  it("has no step, and completes nothing, before the walkthrough is started", () => {
    expect(currentStep(walkthrough, undefined, twoServers, ran)).toBeUndefined();
  });

  it("completes the task when its condition holds", () => {
    const progress = { step: 0, reached: 0, done: [] };
    expect(currentStep(walkthrough, progress, twoServers, undefined)).toMatchObject({
      done: false,
      justDone: false,
    });
    expect(currentStep(walkthrough, progress, twoServers, ran)).toMatchObject({ done: true, justDone: true });
  });

  it("keeps a recorded task done without completing it again", () => {
    const progress = { step: 0, reached: 0, done: [0] };
    expect(currentStep(walkthrough, progress, twoServers, undefined)).toMatchObject({
      done: true,
      justDone: false,
    });
  });

  it("counts a step without a task as done, and stays within the steps", () => {
    const progress = { step: 7, reached: 7, done: [] };
    expect(currentStep(walkthrough, progress, twoServers, undefined)).toMatchObject({ index: 1, done: true });
  });
});

describe("sceneFor", () => {
  const picture = (text: string): Design => ({
    ...twoServers,
    nodes: [],
    edges: [],
    annotations: [{ id: "note", kind: "note", text, position: { x: 0, y: 0 } }],
  });
  const [first, second] = [picture("first"), picture("second")];
  /** Progress up to a step, with every step before it done. */
  const at = (reached: number) => ({ reached, done: Array.from({ length: reached }, (_, i) => i) });
  const lesson = {
    id: "lesson",
    startingDesign: first,
    steps: [read, { ...read, title: "Second", design: second }, { ...read, title: "Third" }],
  };

  it("shows a step's own design the first time, whatever is on the canvas", () => {
    expect(sceneFor(lesson, 1, at(0), twoServers)).toBe(second);
    expect(sceneFor(lesson, 2, at(1), second)).toBeUndefined();
  });

  it("brings back the design an earlier or later step was shown with", () => {
    expect(sceneFor(lesson, 0, at(2), second)).toBe(first);
    expect(sceneFor(lesson, 2, at(2), first)).toBe(second);
    expect(sceneFor(lesson, 1, at(2), second)).toBeUndefined();
  });

  it("leaves a design the learner changed alone", () => {
    expect(sceneFor(lesson, 0, at(2), picture("their own note"))).toBeUndefined();
  });

  it("brings back a finished task as it was solved, and the solution it was built on", () => {
    const solved = { ...twoServers, nodes: twoServers.nodes.slice(0, 1), edges: [] };
    const build = { ...read, title: "Build", task: { ...walkthrough.steps[0]!.task!, example: solved } };
    const steps = [build, { ...read, title: "Look" }, { ...read, title: "New", design: second }];
    const building = { id: "building", startingDesign: first, steps };
    expect(sceneFor(building, 1, at(2), second)).toBe(solved);
    expect(sceneFor(building, 0, at(2), second)).toBe(solved);
    expect(sceneFor(building, 2, at(2), solved)).toBe(second);
  });

  it("brings back the furthest step solved only once its task is done", () => {
    const solved = { ...twoServers, nodes: twoServers.nodes.slice(0, 1), edges: [] };
    const build = { ...read, title: "Build", design: second };
    const task = { ...walkthrough.steps[0]!.task!, example: solved };
    const building = { id: "building", startingDesign: first, steps: [read, { ...build, task }] };
    expect(sceneFor(building, 1, { reached: 1, done: [0] }, first)).toBe(second);
    expect(sceneFor(building, 1, { reached: 1, done: [0, 1] }, first)).toBe(solved);
  });

  it("fills an empty canvas", () => {
    expect(sceneFor(lesson, 0, at(2), { ...first, annotations: [] })).toBe(first);
  });
});

describe("drawingOf", () => {
  const drawn: Design = {
    ...twoServers,
    nodes: [],
    edges: [],
    annotations: [{ id: "note", kind: "note", text: "Look here", position: { x: 0, y: 0 } }],
  };

  it("is the picture a step comes with, for the first step the one the lesson starts with", () => {
    const steps = [read, { ...read, design: drawn }, read];
    expect(drawingOf({ id: "lesson", startingDesign: drawn, steps }, 0)).toBe(drawn);
    expect(drawingOf({ id: "lesson", startingDesign: twoServers, steps }, 1)).toBe(drawn);
    expect(drawingOf({ id: "lesson", startingDesign: drawn, steps }, 2)).toBeUndefined();
  });

  it("is nothing for a design that runs or an empty canvas", () => {
    const steps = [read, { ...read, design: twoServers }];
    const empty = { ...drawn, annotations: [] };
    expect(drawingOf({ id: "lesson", startingDesign: empty, steps }, 0)).toBeUndefined();
    expect(drawingOf({ id: "lesson", startingDesign: empty, steps }, 1)).toBeUndefined();
  });
});
