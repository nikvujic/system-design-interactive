import type { Lesson } from "@sdi/schema";

/**
 * The lesson to go on with: the first one started but not finished, else the first not finished, in
 * their usual order. `undefined` once every lesson is finished.
 */
export function nextLesson<T extends Pick<Lesson, "id">>(
  lessons: readonly T[],
  finished: readonly string[],
  progress: Readonly<Record<string, { reached: number; done: readonly number[] }>>,
): T | undefined {
  const open = lessons.filter((lesson) => !finished.includes(lesson.id));
  // Opening a lesson records its first step, so looking into one does not count as starting it.
  const started = open.find(({ id }) => {
    const at = progress[id];
    return at !== undefined && (at.reached > 0 || at.done.length > 0);
  });
  return started ?? open[0];
}
