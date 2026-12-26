import { z } from "zod";
import { field, NodeBase } from "./parts";

/**
 * An event stream (a partitioned log, like Kafka): published events are kept in order in partitions,
 * chosen by each event's key, and the workers reading it share the partitions out among themselves.
 */
export const StreamNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("stream"),
  partitions: z
    .number()
    .int()
    .min(1)
    .max(32)
    .default(4)
    .meta(
      field({
        title: "Partitions",
        description:
          "The parts the stream is split into. Each event goes to the partition its key picks, so events with the same key stay in order. Each partition is read by one worker at a time, one event after another, so the partitions cap how many events are worked on at once: workers beyond them have nothing to read.",
      }),
    ),
});
