import type { Lesson } from "@sdi/schema";
import { FOUNDATION_LESSONS } from "./foundations";

/** Every lesson, in the order the app lists them: by level, from first steps to advanced. */
export const LESSONS: readonly Lesson[] = [...FOUNDATION_LESSONS];

/** What each lesson level covers, as the lesson list heads its groups. */
export const LESSON_LEVELS: Readonly<Record<number, string>> = {
  1: "First steps",
  2: "Sharing the load",
  3: "Taking load off the database",
  4: "Limits and trade-offs",
  5: "Doing work later",
  6: "Data across machines",
  7: "When things fail",
  8: "Putting it together",
};

export { conditionMet, type LessonMetrics } from "./conditions";
