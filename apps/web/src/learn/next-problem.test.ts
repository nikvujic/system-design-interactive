import { describe, expect, it } from "vitest";
import { nextProblem } from "./next-problem";

const problem = (id: string, difficulty: number, lessons: string[]) => ({ id, difficulty, lessons });
const PROBLEMS = [
  problem("hard", 6, ["caching"]),
  problem("medium", 4, ["queues"]),
  problem("easy", 2, ["caching", "queues"]),
];

describe("nextProblem", () => {
  it("suggests nothing before anything is begun", () => {
    expect(nextProblem(PROBLEMS, [], [])).toBeUndefined();
  });

  it("suggests the easiest unsolved problem whose lessons are all finished", () => {
    expect(nextProblem(PROBLEMS, [], ["queues"])).toEqual({ problem: PROBLEMS[1], prepared: true });
    expect(nextProblem(PROBLEMS, [], ["queues", "caching"])).toEqual({
      problem: PROBLEMS[2],
      prepared: true,
    });
    expect(nextProblem(PROBLEMS, ["easy", "medium"], ["queues", "caching"])).toEqual({
      problem: PROBLEMS[0],
      prepared: true,
    });
  });

  it("falls back to the easiest unsolved one", () => {
    expect(nextProblem(PROBLEMS, ["easy"], [])).toEqual({ problem: PROBLEMS[1], prepared: false });
  });

  it("suggests nothing once every problem is solved", () => {
    expect(nextProblem(PROBLEMS, ["easy", "medium", "hard"], ["caching"])).toBeUndefined();
  });
});
