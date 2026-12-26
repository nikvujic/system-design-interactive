import { z } from "zod";
import { CalledLocation, field, NodeBase, ServiceTimeSchema } from "./parts";

/** How many of an item's copies must answer; `quorum` is more than half of them. */
const CONSISTENCY = ["one", "quorum", "all"] as const;

export type Consistency = (typeof CONSISTENCY)[number];

const CONSISTENCY_LABELS: Record<Consistency, string> = {
  one: "One copy",
  quorum: "A quorum (more than half)",
  all: "All copies",
};

/** How many copies must answer a read or write, of the `copies` there are of each item. */
export function copiesNeeded(consistency: Consistency, copies: number): number {
  return consistency === "one" ? 1 : consistency === "all" ? copies : Math.floor(copies / 2) + 1;
}

/**
 * A NoSQL database (a partitioned, replicated store, like Cassandra or DynamoDB): several equal machines,
 * with each item on a few of them. Reads and writes choose how many copies must answer.
 */
export const NosqlDatabaseNodeSchema = z
  .object({
    ...NodeBase,
    type: z.literal("nosql_database"),
    machines: z
      .number()
      .int()
      .min(1)
      .max(24)
      .default(3)
      .meta(
        field({
          title: "Machines",
          description:
            "Equal machines that share the data out. Each item belongs to a few of them, picked by its key, so more machines carry more reads and more writes. A very popular item still lands on the few that hold it.",
        }),
      ),
    /** Machines that hold each item: the replication factor. */
    copies: z
      .number()
      .int()
      .min(1)
      .max(5)
      .default(3)
      .meta(
        field({
          title: "Copies of each item",
          description:
            "How many machines hold each item. More copies survive more failures and share a popular item's reads, but every write is work for each of them.",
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
          description: "Reads and writes each machine processes at the same time, one per core.",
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
            "Reads and writes that can be in one machine at once, running or waiting for a core. Beyond this, the machine refuses new ones.",
        }),
      ),
    readConsistency: z
      .enum(CONSISTENCY)
      .default("quorum")
      .meta(
        field({
          title: "Reads ask",
          choices: CONSISTENCY_LABELS,
          description:
            "How many copies a read asks; it waits for all of them and takes the newest answer. One is the fastest and the least work, but that copy may not have the latest write yet. When reads and writes together ask more copies than there are, a read always meets the latest confirmed write.",
        }),
      ),
    writeConsistency: z
      .enum(CONSISTENCY)
      .default("quorum")
      .meta(
        field({
          title: "Writes wait for",
          choices: CONSISTENCY_LABELS,
          description:
            "Every write goes to all copies; this is how many must have saved it before it is confirmed. Waiting for all makes a write as slow as the slowest copy, and makes it fail while any copy is down.",
        }),
      ),
    readTime: ServiceTimeSchema.meta(
      field({
        title: "Read time",
        description: "How long reading one item takes on one machine's core, not counting waiting.",
      }),
    ),
    writeTime: ServiceTimeSchema.meta(
      field({
        title: "Write time",
        description: "How long saving one item takes on one machine's core, not counting waiting.",
      }),
    ),
    location: CalledLocation,
  })
  .refine((store) => store.maxConnections >= store.cores, {
    message: "Max connections must be at least the number of cores",
    path: ["maxConnections"],
  })
  .refine((store) => store.copies <= store.machines, {
    message: "Each copy of an item needs a machine of its own, so copies cannot exceed machines",
    path: ["copies"],
  });

export type NosqlDatabaseNode = z.infer<typeof NosqlDatabaseNodeSchema>;
