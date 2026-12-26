import type { Lesson } from "@sdi/schema";
import { LOAD_BALANCING } from "./level-2-sharing-the-load/lesson-03-load-balancing";
import { BOTTLENECKS } from "./level-2-sharing-the-load/lesson-04-bottlenecks";
import { AUTOSCALING } from "./level-2-sharing-the-load/lesson-71-autoscaling";

/** Level 2: Sharing the load. */
export const SHARING_THE_LOAD: Lesson[] = [LOAD_BALANCING, BOTTLENECKS, AUTOSCALING];
