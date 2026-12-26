import type { Lesson } from "@sdi/schema";
import { CACHING } from "./level-3-database-load/lesson-05-caching";
import { READ_REPLICAS } from "./level-3-database-load/lesson-06-read-replicas";
import { CDN_AND_OBJECT_STORAGE } from "./level-3-database-load/lesson-31-cdn-and-object-storage";

/** Level 3: Taking load off the database. */
export const DATABASE_LOAD: Lesson[] = [CACHING, READ_REPLICAS, CDN_AND_OBJECT_STORAGE];
