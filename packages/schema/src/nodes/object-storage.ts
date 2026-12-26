import { z } from "zod";
import { field, NodeBase, ServiceTimeSchema } from "./parts";

/**
 * Object storage: files kept by a managed service with practically unlimited room and throughput,
 * but a slow first byte compared with a database or cache.
 */
export const ObjectStorageNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("object_storage"),
  responseTime: ServiceTimeSchema.meta(
    field({
      title: "Time to first byte",
      description:
        "How long the service takes to start answering a request. It handles any number of requests at once, so nothing ever waits.",
    }),
  ),
});

export type ObjectStorageNode = z.infer<typeof ObjectStorageNodeSchema>;
