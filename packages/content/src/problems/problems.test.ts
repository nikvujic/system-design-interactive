import { describe, expect, it } from "vitest";
import { GLOSSARY, termsIn } from "../glossary";
import { LESSONS } from "../lessons";
import { PROBLEMS } from "./index";

describe("PROBLEMS", () => {
  it("only refers to glossary terms that exist", () => {
    for (const problem of PROBLEMS) {
      const phaseTexts = problem.phases.flatMap((phase) => [phase.story, ...phase.hints]);
      for (const text of [problem.story, problem.debrief, ...problem.hints, ...phaseTexts]) {
        for (const id of termsIn(text)) expect(GLOSSARY, `${problem.id}: [[${id}]]`).toHaveProperty(id);
      }
    }
  });

  it("names lessons that exist for every problem", () => {
    const lessons = new Set(LESSONS.map((lesson) => lesson.id));
    for (const problem of PROBLEMS) {
      expect(problem.lessons.length, problem.id).toBeGreaterThan(0);
      for (const id of problem.lessons) expect(lessons, `${problem.id}: ${id}`).toContain(id);
    }
  });

  it("gives every problem its own id", () => {
    const ids = PROBLEMS.map((problem) => problem.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
