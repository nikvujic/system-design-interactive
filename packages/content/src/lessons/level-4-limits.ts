import type { Lesson } from "@sdi/schema";
import { CACHE_HIT_RATE } from "./level-4-limits/lesson-07-cache-hit-rate";
import { QUEUES } from "./level-4-limits/lesson-08-queues";
import { CONNECTION_LIMITS } from "./level-4-limits/lesson-09-connection-limits";
import { CACHE_WRITES } from "./level-4-limits/lesson-22-cache-writes";
import { SERVERLESS } from "./level-4-limits/lesson-73-serverless";
import { HTTP_CACHING } from "./level-4-limits/lesson-84-http-caching";
import { CACHE_EVICTION } from "./level-4-limits/lesson-91-cache-eviction";

/** Level 4: Limits and trade-offs. */
export const LIMITS: Lesson[] = [
  CACHE_HIT_RATE,
  CACHE_WRITES,
  CACHE_EVICTION,
  HTTP_CACHING,
  QUEUES,
  CONNECTION_LIMITS,
  SERVERLESS,
];
