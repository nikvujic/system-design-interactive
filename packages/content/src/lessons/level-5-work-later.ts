import type { Lesson } from "@sdi/schema";
import { BACKGROUND_WORK } from "./level-5-work-later/lesson-10-background-work";
import { DELIVERY_GUARANTEES } from "./level-5-work-later/lesson-23-delivery-guarantees";
import { BACKPRESSURE } from "./level-5-work-later/lesson-41-backpressure";
import { EVENT_ORDERING } from "./level-5-work-later/lesson-43-event-ordering";
import { STREAMS } from "./level-5-work-later/lesson-74-streams";

/** Level 5: Doing work later. */
export const WORK_LATER: Lesson[] = [
  BACKGROUND_WORK,
  DELIVERY_GUARANTEES,
  BACKPRESSURE,
  EVENT_ORDERING,
  STREAMS,
];
