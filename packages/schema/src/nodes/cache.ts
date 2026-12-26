import { z } from "zod";
import { CalledLocation, field, NodeBase, ServiceTimeSchema } from "./parts";

export const CacheNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("cache"),
  /** Items the cache can hold; when full, the least recently used one is dropped. */
  capacityItems: z
    .number()
    .int()
    .min(1)
    .max(1_000_000)
    .meta(
      field({
        title: "Size",
        unit: "items",
        description:
          "Data items it can hold. When it is full, the item that was not used for the longest time is dropped.",
      }),
    ),
  /** Lookups inside the cache at once, running or waiting; beyond this, new ones are refused. */
  maxConnections: z
    .number()
    .int()
    .min(1)
    .max(1_000_000)
    .meta(
      field({
        title: "Max connections",
        description:
          "Lookups that can be in the cache at once. They run one at a time; the others wait. Beyond this, new lookups are refused and their requests fail.",
      }),
    ),
  /** How long a stored item stays valid; 0 keeps it until it is dropped to make room. */
  ttlSeconds: z
    .number()
    .int()
    .min(0)
    .max(3600)
    .default(0)
    .meta(
      field({
        title: "Time to live",
        unit: "s",
        description:
          "How long a stored item stays valid. After that, the next lookup misses and the server fetches the item from the database again. 0 keeps items until the cache needs the room.",
      }),
    ),
  /** What servers do when several requests miss the same item at once. */
  onMiss: z
    .enum(["every_request_fetches", "first_request_fetches"])
    .default("every_request_fetches")
    .meta(
      field({
        title: "On a miss",
        description:
          "Every request fetches: each request that misses queries the database itself. First request fetches (request coalescing): on each server, only the first request that misses an item queries the database, and other requests for the same item wait for that answer.",
      }),
    ),
  lookupTime: ServiceTimeSchema.meta(
    field({
      title: "Lookup time",
      description: "How long one lookup takes, not counting waiting.",
    }),
  ),
  location: CalledLocation,
});

export type CacheNode = z.infer<typeof CacheNodeSchema>;
