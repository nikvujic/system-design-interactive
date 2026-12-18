import type { Lesson } from "@sdi/schema";
import { FIRST_STEPS } from "./level-1-first-steps";
import { SHARING_THE_LOAD } from "./level-2-sharing-the-load";
import { DATABASE_LOAD } from "./level-3-database-load";
import { LIMITS } from "./level-4-limits";
import { WORK_LATER } from "./level-5-work-later";
import { DATA_ACROSS_MACHINES } from "./level-6-data-across-machines";
import { FAILURES } from "./level-7-failures";
import { PUTTING_IT_TOGETHER } from "./level-8-putting-it-together";
import { CASE_STUDIES } from "./level-9-case-studies";

/** Every lesson, in the order the app lists them: by level, from first steps to advanced. */
export const LESSONS: readonly Lesson[] = [
  ...FIRST_STEPS,
  ...SHARING_THE_LOAD,
  ...DATABASE_LOAD,
  ...LIMITS,
  ...WORK_LATER,
  ...DATA_ACROSS_MACHINES,
  ...FAILURES,
  ...PUTTING_IT_TOGETHER,
  ...CASE_STUDIES,
];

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
  9: "Case studies",
};

export { conditionMet, type LessonMetrics } from "./conditions";
