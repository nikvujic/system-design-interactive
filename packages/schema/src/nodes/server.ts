import { z } from "zod";
import { DnsWeight, field, NodeBase, RegionLocation, ServiceTimeSchema } from "./parts";

export const ServerNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("server"),
  cores: z
    .number()
    .int()
    .min(1)
    .max(256)
    .meta(field({ title: "Cores", description: "Requests processed at the same time, one per core." })),
  /** Requests that can wait for a free core; beyond this, new requests are rejected. */
  queueCapacity: z
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .meta(
      field({
        title: "Queue size",
        unit: "requests",
        description:
          "Requests that can wait for a free core. When the queue is full, new requests are rejected.",
      }),
    ),
  /** Requests it has open at once, worked on or waiting for a node it calls; 0 means no limit. */
  maxInProgress: z
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .default(0)
    .meta(
      field({
        title: "Max in progress",
        unit: "requests",
        description:
          "Requests it can have open at once: worked on, or waiting for an answer from something it calls. Each one holds a thread or memory, so real servers have such a limit. When it is reached, new requests wait in the queue. 0: no limit.",
      }),
    ),
  serviceTime: ServiceTimeSchema,
  location: RegionLocation,
  dnsWeight: DnsWeight,
  /**
   * The availability zone the server runs in, within its region. It changes nothing in the simulation by
   * itself; a zone outage crashes every server in the zone.
   */
  zone: z
    .enum(["none", "a", "b", "c"])
    .default("none")
    .meta(
      field({
        title: "Zone",
        description:
          "Which availability zone of its region the server runs in: a separate data center with its own power and network, a millisecond or two from the others. A whole zone can fail at once, so servers spread over zones keep running when one goes. None: not chosen, so it runs in zone a, as providers place it by default.",
        choices: { none: "None", a: "Zone a", b: "Zone b", c: "Zone c" },
      }),
    ),
});

export type ServerNode = z.infer<typeof ServerNodeSchema>;
