import { z } from "zod";
import { CalledLocation, field, NodeBase, ServiceTimeSchema } from "./parts";

/**
 * A search index (an inverted index on its own machines, like Elasticsearch): it finds items by their
 * words. The database it is connected from passes it every saved change, which it works in afterwards, so
 * its results can be behind the data.
 */
export const SearchIndexNodeSchema = z
  .object({
    ...NodeBase,
    type: z.literal("search_index"),
    shards: z
      .number()
      .int()
      .min(1)
      .max(12)
      .default(2)
      .meta(
        field({
          title: "Shards",
          description:
            "Parts the index is split into, each on its own machines. A match can be in any of them, so every search asks all shards and waits for the slowest. More shards make each one's part smaller and quicker, and split the changes between them.",
        }),
      ),
    copies: z
      .number()
      .int()
      .min(1)
      .max(5)
      .default(1)
      .meta(
        field({
          title: "Copies of each shard",
          description:
            "Machines that hold each shard. They share its searches, so more copies answer more searches, but each of them works in every change.",
        }),
      ),
    cores: z
      .number()
      .int()
      .min(1)
      .max(256)
      .meta(
        field({
          title: "Cores",
          description: "Searches and changes each machine works on at the same time, one per core.",
        }),
      ),
    maxConnections: z
      .number()
      .int()
      .min(1)
      .max(1_000_000)
      .meta(
        field({
          title: "Max connections",
          description:
            "Searches that can be in one machine at once, running or waiting for a core. Beyond this, the machine refuses new ones. Changes from the database are never refused; they wait.",
        }),
      ),
    searchTime: ServiceTimeSchema.meta(
      field({
        title: "Search time",
        description:
          "How long one search takes one core with the whole index in one shard, not counting waiting. With more shards each does its part of that, and at least a tenth.",
      }),
    ),
    indexTime: ServiceTimeSchema.meta(
      field({
        title: "Time to index a change",
        description:
          "How long working one changed item into the index takes one core, on every copy of its shard.",
      }),
    ),
    location: CalledLocation,
  })
  .refine((index) => index.maxConnections >= index.cores, {
    message: "Max connections must be at least the number of cores",
    path: ["maxConnections"],
  });

export type SearchIndexNode = z.infer<typeof SearchIndexNodeSchema>;
