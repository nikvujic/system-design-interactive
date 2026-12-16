import { z } from "zod";
import { type Design, DesignSchema, DraftDesignSchema, type Node, NodeSchema } from "./design";
import { StepSchema } from "./lesson";
import { ScenarioSchema } from "./scenario";
import { TargetSchema } from "./targets";

/** Every node type, taken from the node schema so a new component is accepted here too. */
const NodeType = z.enum(
  NodeSchema.options.map((option) => option.shape.type.value) as [Node["type"], ...Node["type"][]],
);

/**
 * A part of the starting design the user may not change. Without `fields` the whole node is fixed:
 * it cannot be removed and none of its settings change. With `fields`, only those settings are fixed
 * (for example a database's cores), and the rest of the node stays editable.
 */
export const LockSchema = z.object({
  node: z.string().min(1),
  fields: z.array(z.string().min(1)).min(1).optional(),
});

/**
 * One problem: a story, a starting design that misses its targets, the scenarios a solution is checked
 * with, and the targets it must meet. The visible scenario is the one the user runs; the hidden ones
 * also count when checking, and the story must say honestly what they test.
 */
export const ProblemSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    version: z.number().int().positive(),
    title: z.string().min(1),
    track: z.string().min(1),
    /** 1 (first steps) to 10. */
    difficulty: z.number().int().min(1).max(10),
    concepts: z.array(z.string().min(1)).min(1),
    /** The component kinds the user can add. */
    unlockedComponents: z.array(NodeType).min(1),
    /** The narrative, in plain text with blank lines between paragraphs. */
    story: z.string().min(1),
    /** May be incomplete, such as only the users and a database, for a problem built from scratch. */
    startingDesign: DraftDesignSchema,
    locks: z.array(LockSchema).default([]),
    visibleScenario: ScenarioSchema,
    hiddenScenarios: z.array(ScenarioSchema).default([]),
    /** Seeds every scenario runs with when checking; the worst result counts. */
    seeds: z.array(z.number().int()).min(1).default([1, 2, 3]),
    targets: z.array(TargetSchema).min(1),
    /** From a gentle nudge to nearly the answer. */
    hints: z.array(z.string().min(1)).default([]),
    /** Designs known to pass; checked in tests, never shown before solving. */
    referenceSolutions: z.array(DesignSchema).min(1),
    /** Shown after solving: what the problem taught and how it applies to real systems. */
    debrief: z.string().min(1),
    /**
     * A walk through one way to solve the problem, in the steps lessons use, for a learner who asks
     * for it. It explains why each change helps rather than only showing the answer.
     */
    guide: z.array(StepSchema).default([]),
  })
  .superRefine((problem, ctx) => {
    problem.locks.forEach((lock, i) => {
      const node = problem.startingDesign.nodes.find((n) => n.id === lock.node);
      if (!node) {
        ctx.addIssue({
          code: "custom",
          path: ["locks", i, "node"],
          message: `"${lock.node}" is not in the starting design`,
        });
        return;
      }
      for (const field of lock.fields ?? []) {
        if (!(field in node)) {
          ctx.addIssue({
            code: "custom",
            path: ["locks", i, "fields"],
            message: `${lock.node} has no setting "${field}"`,
          });
        }
      }
    });
  });

export type Lock = z.infer<typeof LockSchema>;
export type Problem = z.infer<typeof ProblemSchema>;

/** What a node's settings are, without where it sits on the canvas. */
function settings(node: Node): Record<string, unknown> {
  const { position: _position, ...rest } = node;
  return rest;
}

/**
 * The problem's rules a design breaks, in plain words: components the problem has not unlocked, and
 * locked nodes or settings that were removed or changed from the starting design. Empty when it keeps
 * to the rules.
 */
export function ruleViolations(problem: Problem, design: Design): string[] {
  const violations: string[] = [];
  const unlocked = new Set<string>(problem.unlockedComponents);
  const starting = new Map(problem.startingDesign.nodes.map((node) => [node.id, node]));
  for (const node of design.nodes) {
    // A starting node may stay even if its kind is not unlocked, but not a new node reusing its id.
    if (!unlocked.has(node.type) && starting.get(node.id)?.type !== node.type) {
      violations.push(`${node.id}: this problem does not use the ${node.type.replace("_", " ")} component`);
    }
  }
  for (const lock of problem.locks) {
    const before = starting.get(lock.node);
    const after = design.nodes.find((node) => node.id === lock.node);
    if (!before) continue;
    if (!after) {
      violations.push(`${lock.node}: is set by the problem and cannot be removed`);
      continue;
    }
    const was = settings(before);
    const now = settings(after);
    const fields = lock.fields ?? [...new Set([...Object.keys(was), ...Object.keys(now)])];
    const changed = fields.filter((field) => JSON.stringify(was[field]) !== JSON.stringify(now[field]));
    if (changed.length > 0) {
      violations.push(
        `${lock.node}: ${changed.join(", ")} ${changed.length === 1 ? "is" : "are"} set by the problem`,
      );
    }
  }
  return violations;
}

/**
 * Components the problem sets (its locked nodes, other than clients) that requests from the clients
 * never reach. A solution has to use what the problem gives it, such as a database it fixes, so
 * Check solution reports these. The editor does not prevent them, since a design is incomplete
 * while it is being built.
 */
export function unreachedNodes(problem: Problem, design: Design): string[] {
  const reached = new Set(design.nodes.filter((node) => node.type === "clients").map((node) => node.id));
  const pending = [...reached];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    for (const edge of design.edges) {
      if (edge.from === id && !reached.has(edge.to)) {
        reached.add(edge.to);
        pending.push(edge.to);
      }
    }
  }
  return problem.locks
    .map((lock) => design.nodes.find((node) => node.id === lock.node))
    .filter((node): node is Node => node !== undefined && node.type !== "clients" && !reached.has(node.id))
    .map(
      (node) => `${node.id}: is set by the problem, so requests must reach it; connect it into the design`,
    );
}
