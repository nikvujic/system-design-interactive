import { z } from "zod";

/**
 * Node ids appear in links, error messages and random-stream names, so they are kept simple:
 * lower-case letters, digits and dashes, starting with a letter or digit.
 */
export const NodeIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "Use lower-case letters, digits and dashes (max 64)");

export const NodeId = NodeIdSchema;

export const Position = z.object({ x: z.number(), y: z.number() });

/**
 * Field descriptions for forms and help text, attached with `.meta()` and carried into
 * `nodeJsonSchema`. `title` is the label, `description` explains the field in plain words, `unit`
 * is shown next to the value, and `initial` gives starting values when switching between variants.
 */
// A type alias rather than an interface: Zod's `.meta()` accepts any extra keys, which only type
// aliases satisfy.
export type FieldMeta = {
  title?: string;
  description?: string;
  unit?: string;
  initial?: Record<string, number>;
  /** Labels for the choices of a field with a fixed set of values, where the stored value reads badly. */
  choices?: Record<string, string>;
};

export const field = (meta: FieldMeta) => meta;

/** How long one request takes on a server. Durations are in milliseconds. */
export const ServiceTimeSchema = z
  .discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("constant"),
        ms: z
          .number()
          .positive()
          .meta(field({ title: "Time", unit: "ms" })),
      })
      .meta(
        field({
          title: "Fixed",
          description: "Every request takes exactly the same time.",
          initial: { ms: 2 },
        }),
      ),
    z
      .object({
        kind: z.literal("exponential"),
        meanMs: z
          .number()
          .positive()
          .meta(field({ title: "Average", unit: "ms" })),
      })
      .meta(
        field({
          title: "Random (exponential)",
          description: "Mostly short, sometimes much longer. The classic textbook model.",
          initial: { meanMs: 2 },
        }),
      ),
    z
      .object({
        kind: z.literal("lognormal"),
        medianMs: z
          .number()
          .positive()
          .meta(field({ title: "Typical (median)", unit: "ms" })),
        p99Ms: z
          .number()
          .positive()
          .meta(
            field({
              title: "Slowest 1% (p99)",
              unit: "ms",
              description: "99% of requests are faster than this.",
            }),
          ),
      })
      .refine((t) => t.p99Ms >= t.medianMs, {
        message: "p99 must be at least the typical (median) time",
        path: ["p99Ms"],
      })
      .meta(
        field({
          title: "Typical with a slow tail",
          description:
            "Most requests take about the typical time; a few are much slower, as in real services.",
          initial: { medianMs: 2, p99Ms: 8 },
        }),
      ),
  ])
  .meta(
    field({
      title: "Processing time",
      description: "How long one request takes on a core, not counting waiting.",
    }),
  );

export type ServiceTimeSpec = z.infer<typeof ServiceTimeSchema>;

export const NodeBase = { id: NodeId, position: Position.optional() };

/** Parts of the world that users and regions can be in; `none` leaves the place unsaid. */
export const LOCATIONS = ["none", "north_america", "europe", "asia"] as const;

export type Location = (typeof LOCATIONS)[number];

/** Names of the places, for labels. */
export const LOCATION_LABELS: Record<Location, string> = {
  none: "Not set",
  north_america: "North America",
  europe: "Europe",
  asia: "Asia",
};

/** Where a region's entry runs, for the users' travel to it. */
export const RegionLocation = z
  .enum(LOCATIONS)
  .default("none")
  .meta(
    field({
      title: "Location",
      choices: LOCATION_LABELS,
      description:
        "Where this runs. Users with a location of their own travel to it for the round trip between the two places, in place of their network round trip, and a DNS that routes to the nearest region uses it to pick one. Components it sends to are in the same place unless they say otherwise. When what sends to it is in another place, each request travels the round trip between the two.",
    }),
  );

/** A region entry's share of the users a DNS with weighted routing sends, relative to the other regions'. */
export const DnsWeight = z
  .number()
  .int()
  .min(0)
  .max(100)
  .default(1)
  .meta(
    field({
      title: "DNS weight",
      description:
        "Only used when a DNS with weighted routing sends users here: this region's share, relative to the weights of the DNS's other regions. 3 here and 1 on the other region send three quarters of the users here. 0 makes it a standby, used only when no region with a weight passes the checks.",
    }),
  );

/** Where a component that servers and workers call runs, for the time their calls travel. */
export const CalledLocation = z
  .enum(LOCATIONS)
  .default("none")
  .meta(
    field({
      title: "Location",
      choices: LOCATION_LABELS,
      description:
        "Where this runs. A server or worker in another place waits for the round trip between the two places on every call to it, holding its request open meanwhile. Not set: in the same place as whatever calls it.",
    }),
  );
