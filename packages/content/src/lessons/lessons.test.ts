import { describe, expect, it } from "vitest";
import { testSteps } from "../steps.testing";
import { LESSONS } from "./index";

describe.each(LESSONS.map((lesson) => [lesson.id, lesson] as const))("%s", (_id, lesson) => {
  testSteps(lesson.startingDesign, lesson.steps);
});

describe("LESSONS", () => {
  it("gives every lesson its own id", () => {
    const ids = LESSONS.map((lesson) => lesson.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
