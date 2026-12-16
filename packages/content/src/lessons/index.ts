import type { Lesson } from "@sdi/schema";
import { FOUNDATION_LESSONS } from "./foundations";

/** Every lesson, in the order the app lists them. */
export const LESSONS: readonly Lesson[] = [...FOUNDATION_LESSONS];

export { conditionMet, type LessonMetrics } from "./conditions";
