import { z } from "zod";
import { field, NodeBase } from "./parts";

/**
 * A content delivery network: copies of files kept at edge locations near the users. A request for a
 * file it holds is answered at the edge; anything else travels on to its origin, and the answer is
 * kept for the next request.
 */
export const CdnNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("cdn"),
  /** Time a request spends traveling between the users and the nearest edge location and back. */
  edgeRoundTripMs: z
    .number()
    .int()
    .min(0)
    .max(500)
    .meta(
      field({
        title: "Round trip to the edge",
        unit: "ms",
        description:
          "Time a request spends traveling from the users to the nearest edge location and back. Edges are close to users, so usually 5 to 30 ms. A miss also travels on to the origin, as far as the users' own round trip to it.",
      }),
    ),
  /** Share of data items that are the same for every user, so the edge may keep them. */
  cacheableShare: z
    .number()
    .min(0)
    .max(1)
    .meta(
      field({
        title: "Cacheable share",
        description:
          "Share of the data items that are the same for every user, such as images, videos and scripts, from 0 to 1. The edge can keep only those; pages made for one user, and every write, go to the origin.",
      }),
    ),
  /** Items the edge can hold; when full, the least recently used one is dropped. */
  capacityItems: z
    .number()
    .int()
    .min(1)
    .max(10_000_000)
    .meta(
      field({
        title: "Size",
        unit: "items",
        description:
          "Files the edge can hold. When it is full, the one that was not used for the longest time is dropped.",
      }),
    ),
  /** How long a kept item stays valid; 0 keeps it until it is dropped to make room. */
  ttlSeconds: z
    .number()
    .int()
    .min(0)
    .max(86_400)
    .meta(
      field({
        title: "Time to live",
        unit: "s",
        description:
          "How long the edge keeps a file before asking the origin again. A change at the origin reaches users only after this. 0 keeps files until the edge needs the room.",
      }),
    ),
});

export type CdnNode = z.infer<typeof CdnNodeSchema>;
