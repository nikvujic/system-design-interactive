import { describe, expect, it } from "vitest";
import { nextLesson } from "./next-lesson";

const LESSONS = [{ id: "a" }, { id: "b" }, { id: "c" }];
const at = (reached: number, done: number[] = []) => ({ step: reached, reached, done });

describe("nextLesson", () => {
  it("is the first lesson at the start, and the first unfinished one later", () => {
    expect(nextLesson(LESSONS, [], {})?.id).toBe("a");
    expect(nextLesson(LESSONS, ["a"], {})?.id).toBe("b");
  });

  it("prefers a lesson that was started over an earlier one that was not", () => {
    expect(nextLesson(LESSONS, [], { c: at(2) })?.id).toBe("c");
    expect(nextLesson(LESSONS, [], { b: at(0, [0]) })?.id).toBe("b");
  });

  it("does not count a lesson that was only opened, or one already finished", () => {
    expect(nextLesson(LESSONS, [], { b: at(0) })?.id).toBe("a");
    expect(nextLesson(LESSONS, ["b"], { b: at(3) })?.id).toBe("a");
  });

  it("is nothing once all are finished", () => {
    expect(nextLesson(LESSONS, ["a", "b", "c"], {})).toBeUndefined();
  });
});
