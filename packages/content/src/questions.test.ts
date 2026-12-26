import type { Question } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LESSONS } from "./lessons";
import { PROBLEMS } from "./problems";

const QUESTIONS: { where: string; question: Question }[] = [
  ...LESSONS.map((lesson) => ({ title: lesson.title, steps: lesson.steps })),
  ...PROBLEMS.map((problem) => ({ title: problem.title, steps: problem.guide ?? [] })),
].flatMap(({ title, steps }) =>
  steps.flatMap((step, i) =>
    step.question ? [{ where: `${title}, step ${i + 1}`, question: step.question }] : [],
  ),
);

/** How long the longest right answer is, compared with the longest wrong one. */
function relativeLength(question: Question): number {
  const longest = (correct: boolean) =>
    Math.max(...question.options.filter((o) => o.correct === correct).map((o) => o.text.length));
  return longest(true) / longest(false);
}

describe("questions", () => {
  it("offers at least three answers, all different", () => {
    for (const { where, question } of QUESTIONS) {
      const texts = question.options.map((option) => option.text);
      expect(texts.length, where).toBeGreaterThanOrEqual(3);
      expect(new Set(texts).size, where).toBe(texts.length);
    }
  });

  it("has no right answer that stands out by its length", () => {
    const standingOut = QUESTIONS.filter(({ question }) => {
      const ratio = relativeLength(question);
      return ratio > 1.4 || ratio < 0.6;
    });
    expect(standingOut.map(({ where }) => where)).toEqual([]);
  });

  it("does not let a reader find the right answer by picking the longest", () => {
    const longest = QUESTIONS.filter(({ question }) => relativeLength(question) > 1);
    // With three answers each, about a third is what chance gives.
    expect(longest.length / QUESTIONS.length).toBeLessThan(0.45);
  });
});
