import type { Lesson } from "@sdi/schema";

/**
 * The lesson to go on with, for a learner who has begun: the one last open if it is under way, else the
 * first one under way, else the first not finished. `undefined` before anything was begun, when the
 * first lesson is the obvious start, and once every lesson is finished.
 */
export function nextLesson<T extends Pick<Lesson, "id">>(
  lessons: readonly T[],
  finished: readonly string[],
  progress: Readonly<Record<string, { reached: number; done: readonly number[] }>>,
  lastOpen: string | undefined,
): T | undefined {
  const open = lessons.filter((lesson) => !finished.includes(lesson.id));
  // Opening a lesson records its first step, so looking into one does not count as starting it.
  const underWay = open.filter(({ id }) => {
    const at = progress[id];
    return at !== undefined && (at.reached > 0 || at.done.length > 0);
  });
  if (underWay.length === 0 && open.length === lessons.length) return undefined;
  return underWay.find((lesson) => lesson.id === lastOpen) ?? underWay[0] ?? open[0];
}
