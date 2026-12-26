import { z } from "zod";
import { CalledLocation, field, NodeBase, ServiceTimeSchema } from "./parts";

export const DatabaseNodeSchema = z
  .object({
    ...NodeBase,
    type: z.literal("database"),
    cores: z
      .number()
      .int()
      .min(1)
      .max(256)
      .meta(field({ title: "Cores", description: "Queries processed at the same time, one per core." })),
    /** Queries inside the database at once, running or waiting; beyond this, new ones are refused. */
    maxConnections: z
      .number()
      .int()
      .min(1)
      .max(1_000_000)
      .meta(
        field({
          title: "Max connections",
          description:
            "Queries that can be in the database at once, running or waiting for a core. Beyond this, new queries are refused and their requests fail.",
        }),
      ),
    /** Copies that answer reads, kept up to date by asynchronous replication. */
    readReplicas: z
      .number()
      .int()
      .min(0)
      .max(5)
      .default(0)
      .meta(
        field({
          title: "Read replicas",
          description:
            "Copies of the database, each with the same cores and connections, that answer the reads. Writes still go to the main database (the primary), which then copies every change to each replica. Until a replica has applied a change, it returns the old data.",
        }),
      ),
    /** Separate databases that each hold part of the data, chosen by the item a request asks for. */
    shards: z
      .number()
      .int()
      .min(1)
      .max(8)
      .default(1)
      .meta(
        field({
          title: "Shards",
          description:
            "Splits the data across this many databases, each with the cores and connections set here. Every request goes to the one shard that holds its item, so reads and writes are both shared out. A very popular item still lands on a single shard.",
        }),
      ),
    readTime: ServiceTimeSchema.meta(
      field({
        title: "Read time",
        description: "How long one query that reads data takes on a core, not counting waiting.",
      }),
    ),
    writeTime: ServiceTimeSchema.meta(
      field({
        title: "Write time",
        description:
          "How long one query that changes data takes on a core, not counting waiting. Usually longer than a read, because the change must be saved safely to disk.",
      }),
    ),
    searchTime: ServiceTimeSchema.default({ kind: "lognormal", medianMs: 40, p99Ms: 150 }).meta(
      field({
        title: "Search time",
        description:
          "How long searching the data by words takes on a core, not counting waiting. It reads through many rows, so it takes far longer than reading one item. Only matters when users search and no search index answers them.",
      }),
    ),
    /** How long a write keeps the row it changed locked after its work; 0 leaves row locks out. */
    rowLockMs: z
      .number()
      .min(0)
      .max(10_000)
      .default(0)
      .meta(
        field({
          title: "Row stays locked",
          unit: "ms",
          description:
            "How long a write keeps the row it changed locked after its own work, until its transaction is saved. Other writes to the same row wait their turn, each using a connection but no core; reads do not wait. So one row takes only so many writes a second, however large the database is. 0 leaves row locks out of the simulation.",
        }),
      ),
    /** The rows an item's data is split over; each write changes one of them, picked at random. */
    rowsPerItem: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(1)
      .meta(
        field({
          title: "Rows per item",
          description:
            "Splits what is written about each item, such as its stock, over this many rows. Each write changes one of them at random, so writes to the same item wait for each other less. A reader has to add the rows up to know the total. Only matters when writes lock rows.",
        }),
      ),
    location: CalledLocation,
    /** For a copy of another database: whether that database waits for this copy before answering a write. */
    replication: z
      .enum(["asynchronous", "synchronous"])
      .default("asynchronous")
      .meta(
        field({
          title: "Copying",
          description:
            "Only for a database that copies another, connected from it. Asynchronous: the other database answers a write as soon as it has saved it, and the change reaches this copy after traveling here, so reads here can be out of date for a while. Synchronous: it waits until this copy has the change too, adding the round trip between them to every write, so no confirmed write is missing here if the other database is lost. Writes sent to a copy are passed on to the database it copies.",
        }),
      ),
    /** For a copy of another database: how long that database must be down before this copy replaces it; 0 never. */
    takeOverAfterSeconds: z
      .number()
      .int()
      .min(0)
      .max(600)
      .default(0)
      .meta(
        field({
          title: "Takes over after",
          unit: "s",
          description:
            "Only for a database that copies another. When the database it copies has been down this long, this copy becomes the database for the rest of the run: it saves writes itself, and queries sent to the other database come here instead, across the distance from wherever they start. Changes that had not reached it yet are lost. 0: it never takes over, so writes fail until the other database is back.",
        }),
      ),
  })
  .refine((database) => database.maxConnections >= database.cores, {
    message: "Max connections must be at least the number of cores",
    path: ["maxConnections"],
  })
  .refine((database) => database.shards === 1 || database.readReplicas === 0, {
    message: "A sharded database cannot have read replicas",
    path: ["readReplicas"],
  });

export type DatabaseNode = z.infer<typeof DatabaseNodeSchema>;
