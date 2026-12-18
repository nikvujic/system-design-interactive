import { LESSONS, PROBLEMS } from "@sdi/content";
import { describe, expect, it } from "vitest";
import { optionOrder } from "./option-order";

const questions = [
  ...LESSONS.flatMap((lesson) => lesson.steps),
  ...PROBLEMS.flatMap((problem) => problem.guide),
].flatMap((step) => (step.question ? [step.question] : []));

describe("optionOrder", () => {
  it("shows every option once, in the same order every time", () => {
    for (const question of questions) {
      const order = optionOrder(question);
      expect([...order].sort()).toEqual(question.options.map((_, i) => i));
      expect(optionOrder(question)).toEqual(order);
    }
  });

  it("puts the correct answer in no position often enough to guess by it", () => {
    const three = questions.filter((question) => question.options.length === 3);
    expect(three.length).toBeGreaterThan(100);
    for (const position of [0, 1, 2]) {
      const correct = three.filter((q) => q.options[optionOrder(q)[position]!]!.correct).length;
      expect(correct / three.length).toBeGreaterThan(0.23);
      expect(correct / three.length).toBeLessThan(0.45);
    }
  });
});
