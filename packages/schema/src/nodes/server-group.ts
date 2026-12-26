import { z } from "zod";
import { DnsWeight, field, NodeBase, RegionLocation, ServiceTimeSchema } from "./parts";
import { ServerNodeSchema } from "./server";

/**
 * Identical servers that grow and shrink in number with their load (an auto scaling group). Requests
 * to the group take turns among its servers that are running.
 */
export const ServerGroupNodeSchema = z
  .object({
    ...NodeBase,
    type: z.literal("server_group"),
    cores: ServerNodeSchema.shape.cores.meta(
      field({ title: "Cores per server", description: "Requests each server processes at the same time." }),
    ),
    queueCapacity: ServerNodeSchema.shape.queueCapacity.meta(
      field({
        title: "Queue size per server",
        unit: "requests",
        description:
          "Requests that can wait for a free core on each server. Beyond this, new requests are rejected.",
      }),
    ),
    serviceTime: ServiceTimeSchema,
    minServers: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(2)
      .meta(field({ title: "Fewest servers", description: "Servers kept running however quiet it is." })),
    maxServers: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(10)
      .meta(
        field({
          title: "Most servers",
          description: "The limit on servers, however busy it is: a cap on the bill, and on a mistake.",
        }),
      ),
    targetUtilization: z
      .number()
      .min(0.1)
      .max(0.95)
      .default(0.6)
      .meta(
        field({
          title: "Target busy share",
          description:
            "The share of busy cores the group aims for, such as 0.6 for 60%. Every 10 seconds it starts servers when busier than this, and stops one when it would still be below this with one fewer. Lower leaves more room for a sudden rise, at a higher price.",
        }),
      ),
    bootSeconds: z
      .number()
      .min(0)
      .max(600)
      .default(90)
      .meta(
        field({
          title: "Start-up time",
          unit: "s",
          description:
            "How long a new server takes from being started to taking requests: booting the machine and the app. It gets no traffic, and helps nobody, until then.",
        }),
      ),
    location: RegionLocation,
    dnsWeight: DnsWeight,
  })
  .refine((group) => group.minServers <= group.maxServers, {
    message: "The fewest servers cannot be more than the most",
    path: ["maxServers"],
  });

export type ServerGroupNode = z.infer<typeof ServerGroupNodeSchema>;
