import type { Problem } from "@sdi/schema";

/**
 * The problem to try next, for a learner who has begun: the easiest unsolved one whose lessons are all
 * finished (`prepared`), else the easiest unsolved one. Equally difficult problems keep their usual order.
 * `undefined` before any lesson or problem is finished, and once every problem is solved.
 */
export function nextProblem<T extends Pick<Problem, "id" | "difficulty" | "lessons">>(
  problems: readonly T[],
  solved: readonly string[],
  finishedLessons: readonly string[],
): { problem: T; prepared: boolean } | undefined {
  if (solved.length === 0 && finishedLessons.length === 0) return undefined;
  const open = problems
    .filter((problem) => !solved.includes(problem.id))
    .sort((a, b) => a.difficulty - b.difficulty);
  const ready = open.find(
    ({ lessons }) => lessons.length > 0 && lessons.every((id) => finishedLessons.includes(id)),
  );
  const problem = ready ?? open[0];
  return problem && { problem, prepared: ready !== undefined };
}
