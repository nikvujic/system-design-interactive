import { describe, expect, it } from "vitest";
import { nextLesson } from "./next-lesson";

const LESSONS = [{ id: "a" }, { id: "b" }, { id: "c" }];
const at = (reached: number, done: number[] = []) => ({ step: reached, reached, done });
const next = (finished: string[], progress: Record<string, ReturnType<typeof at>>, lastOpen?: string) =>
  nextLesson(LESSONS, finished, progress, lastOpen)?.id;

describe("nextLesson", () => {
  it("is nothing before a lesson was begun, also when one was only opened", () => {
    expect(next([], {})).toBeUndefined();
    expect(next([], { b: at(0) }, "b")).toBeUndefined();
  });

  it("is the lesson last open, rather than an earlier one left halfway", () => {
    expect(next([], { a: at(1), c: at(2) }, "c")).toBe("c");
    expect(next([], { a: at(0, [0]) }, "a")).toBe("a");
  });

  it("is a lesson left halfway when the last one is finished, or was only opened", () => {
    expect(next(["c"], { b: at(1), c: at(3) }, "c")).toBe("b");
    expect(next([], { b: at(1), c: at(0) }, "c")).toBe("b");
  });

  it("is the first unfinished one otherwise, even the very first", () => {
    expect(next(["a"], {}, "a")).toBe("b");
    expect(next(["b", "c"], {}, "c")).toBe("a");
  });

  it("is nothing once all are finished", () => {
    expect(next(["a", "b", "c"], { a: at(2) }, "a")).toBeUndefined();
  });
});
