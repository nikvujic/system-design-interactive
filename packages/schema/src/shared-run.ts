import { z } from "zod";
import { DESIGN_SCHEMA_VERSION, type Design, DesignSchema, formatPath, NodeSchema } from "./design";
import { migrateDesign } from "./migrations";
import { canGoDown, canSlowDown } from "./scenario";

/** Simulated time since the start of the run, in whole microseconds, as the engine keeps it. */
const At = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

/** Something the user changed while a run was playing, and the simulated moment it took effect. */
export const RecordedChangeSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("traffic"),
    at: At,
    node: z.string().min(1),
    requestsPerSecond: z.number().min(0).max(1_000_000),
  }),
  z.object({ type: z.literal("outage"), at: At, node: z.string().min(1), down: z.boolean() }),
  /** `factor` times as long for each request or call; 1 is normal speed again. */
  z.object({
    type: z.literal("slowdown"),
    at: At,
    node: z.string().min(1),
    factor: z.number().min(1).max(100),
  }),
  /** The components whose settings changed, as they are from then on. */
  z.object({ type: z.literal("settings"), at: At, nodes: z.array(NodeSchema).min(1) }),
]);

/** More than a long session of dragging sliders makes; a file or link with more is refused. */
const MAX_CHANGES = 20_000;

/**
 * A run someone else can watch: the design it started from, its seed and what was changed when. The engine
 * is deterministic, so these are enough to play it again exactly as it was.
 */
export const SharedRunSchema = z
  .object({
    version: z.literal(1),
    design: DesignSchema,
    seed: z.number().int(),
    changes: z.array(RecordedChangeSchema).max(MAX_CHANGES).default([]),
  })
  .superRefine((run, ctx) => {
    const byId = new Map(run.design.nodes.map((node) => [node.id, node]));
    run.changes.forEach((change, i) => {
      const refuse = (message: string) => ctx.addIssue({ code: "custom", path: ["changes", i], message });
      if (change.at < (run.changes[i - 1]?.at ?? 0)) refuse("Changes must be listed in time order");
      if (change.type === "settings") {
        for (const node of change.nodes)
          if (byId.get(node.id)?.type !== node.type) refuse(`"${node.id}" is not in the design`);
        return;
      }
      const node = byId.get(change.node);
      const fits =
        node !== undefined &&
        (change.type === "traffic"
          ? node.type === "clients"
          : change.type === "outage"
            ? canGoDown(node)
            : canSlowDown(node));
      if (!fits) refuse(`"${change.node}" cannot have this change`);
    });
  });

export type RecordedChange = z.infer<typeof RecordedChangeSchema>;
export type SharedRun = z.infer<typeof SharedRunSchema>;

export type SharedRunParseResult = { ok: true; run: SharedRun } | { ok: false; errors: string[] };

/** Validates untrusted input, such as the contents of a link, as a shared run, upgrading an older design first. */
export function parseSharedRun(input: unknown): SharedRunParseResult {
  const upgraded =
    typeof input === "object" && input !== null && "design" in input
      ? { ...input, design: migrateDesign(input.design, DESIGN_SCHEMA_VERSION) }
      : input;
  const result = SharedRunSchema.safeParse(upgraded);
  if (result.success) return { ok: true, run: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => `${formatPath(issue.path, "(run)")}: ${issue.message}`),
  };
}

/** The design after a change. Outages and slow-downs are not part of a design, so they leave it as it is. */
export function applyChange(design: Design, change: RecordedChange): Design {
  if (change.type === "traffic")
    return {
      ...design,
      nodes: design.nodes.map((node) =>
        node.id === change.node && node.type === "clients"
          ? { ...node, requestsPerSecond: change.requestsPerSecond }
          : node,
      ),
    };
  if (change.type === "settings") {
    const changed = new Map(change.nodes.map((node) => [node.id, node]));
    // Where a card sits is not a setting, so it stays where the design has it.
    return {
      ...design,
      nodes: design.nodes.map((node) => {
        const next = changed.get(node.id);
        return next ? { ...next, position: node.position } : node;
      }),
    };
  }
  return design;
}
