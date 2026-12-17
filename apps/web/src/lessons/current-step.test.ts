import type { LessonMetrics } from "@sdi/content";
import type { Step } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { twoServers } from "../examples";
import { currentStep } from "./use-lesson-step";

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
const walkthrough = { id: "guide", steps: [watch, read] };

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
    const quiz = { id: "quiz", steps: [ask] };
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
