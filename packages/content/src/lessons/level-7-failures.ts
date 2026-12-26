import type { Lesson } from "@sdi/schema";
import { RETRIES } from "./level-7-failures/lesson-14-retries";
import { RATE_LIMITING } from "./level-7-failures/lesson-21-rate-limiting";
import { TIMEOUTS_AND_BREAKERS } from "./level-7-failures/lesson-25-timeouts-and-breakers";
import { AVAILABILITY } from "./level-7-failures/lesson-40-availability";
import { SCHEMA_MIGRATIONS } from "./level-7-failures/lesson-44-schema-migrations";
import { BULKHEADS } from "./level-7-failures/lesson-45-bulkheads";
import { TAIL_LATENCY } from "./level-7-failures/lesson-46-tail-latency";
import { REGIONS } from "./level-7-failures/lesson-47-regions";
import { SERVER_CRASHES } from "./level-7-failures/lesson-70-server-crashes";
import { LOAD_TESTS_AND_DRILLS } from "./level-7-failures/lesson-89-load-tests-and-drills";
import { FINDING_THE_FAULT } from "./level-7-failures/lesson-96-finding-the-fault";
import { RESTORING_DATA } from "./level-7-failures/lesson-101-restoring-data";

/** Level 7: When things fail. */
export const FAILURES: Lesson[] = [
  AVAILABILITY,
  SERVER_CRASHES,
  RETRIES,
  RATE_LIMITING,
  TIMEOUTS_AND_BREAKERS,
  SCHEMA_MIGRATIONS,
  BULKHEADS,
  TAIL_LATENCY,
  FINDING_THE_FAULT,
  REGIONS,
  RESTORING_DATA,
  LOAD_TESTS_AND_DRILLS,
];
