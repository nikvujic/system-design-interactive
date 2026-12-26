import { z } from "zod";
import {
  DESIGN_SCHEMA_VERSION,
  type Design,
  DesignSchema,
  DraftDesignSchema,
  formatPath,
  type Node,
  NodeSchema,
  reachedFrom,
} from "./design";
import { StepSchema } from "./lesson";
import { migrateDesign } from "./migrations";
import { ScenarioSchema } from "./scenario";
import { type Target, TargetSchema } from "./targets";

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
 * A later phase of a problem: the story moves on (usually more traffic), and the design the learner
 * built for the phase before must now meet new targets. `traffic` sets clients nodes' request rates
 * (by id) for this phase, in the starting design and in what the problem locks.
 */
export const PhaseSchema = z.object({
  title: z.string().min(1),
  story: z.string().min(1),
  traffic: z.record(z.string(), z.number().positive()).default({}),
  visibleScenario: ScenarioSchema,
  hiddenScenarios: z.array(ScenarioSchema).default([]),
  targets: z.array(TargetSchema).min(1),
  hints: z.array(z.string().min(1)).default([]),
  /** Designs known to pass this phase. */
  referenceSolutions: z.array(DesignSchema).min(1),
  guide: z.array(StepSchema).default([]),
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
    /** Ids of the lessons that teach what this problem practices, the most helpful first. */
    lessons: z.array(z.string().min(1)).default([]),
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
    /** With later phases: the first phase's name, such as "Launch". */
    phaseTitle: z.string().min(1).optional(),
    /** Phases after the first, each checked on the design that passed the one before. */
    phases: z.array(PhaseSchema).default([]),
  })
  .superRefine((problem, ctx) => {
    problem.phases.forEach((phase, i) => {
      for (const id of Object.keys(phase.traffic)) {
        if (!problem.startingDesign.nodes.some((n) => n.id === id && n.type === "clients")) {
          ctx.addIssue({
            code: "custom",
            path: ["phases", i, "traffic", id],
            message: `"${id}" is not a clients node of the starting design`,
          });
        }
      }
    });
    const checkTargets = (targets: readonly Target[], path: (string | number)[]) =>
      targets.forEach(({ clients }, i) => {
        if (clients === undefined) return;
        if (problem.startingDesign.nodes.some((n) => n.id === clients && n.type === "clients")) return;
        ctx.addIssue({
          code: "custom",
          path: [...path, i, "clients"],
          message: `"${clients}" is not a clients node of the starting design`,
        });
      });
    checkTargets(problem.targets, ["targets"]);
    for (const [i, phase] of problem.phases.entries()) checkTargets(phase.targets, ["phases", i, "targets"]);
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
export type Phase = z.infer<typeof PhaseSchema>;

export type ProblemParseResult = { ok: true; problem: Problem } | { ok: false; errors: string[] };

/**
 * Validates untrusted input, such as a problem file, as a problem. The designs inside are upgraded from
 * older formats first, as a design file is. Errors are one-liners with the location.
 */
export function parseProblem(input: unknown): ProblemParseResult {
  const result = ProblemSchema.safeParse(upgradeDesigns(input));
  if (result.success) return { ok: true, problem: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => `${formatPath(issue.path, "(problem)")}: ${issue.message}`),
  };
}

/** Where a problem holds designs: these fields hold one each, and `referenceSolutions` a list. */
const DESIGN_FIELDS: ReadonlySet<string> = new Set(["startingDesign", "design", "example"]);

/** The input with every design in it upgraded, wherever it is: phases and guide steps hold them too. */
function upgradeDesigns(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(upgradeDesigns);
  if (typeof value !== "object" || value === null) return value;
  const upgrade = (design: unknown) => migrateDesign(design, DESIGN_SCHEMA_VERSION);
  return Object.fromEntries(
    Object.entries(value).map(([field, part]) => {
      if (DESIGN_FIELDS.has(field)) return [field, upgrade(part)];
      if (field === "referenceSolutions" && Array.isArray(part)) return [field, part.map(upgrade)];
      return [field, upgradeDesigns(part)];
    }),
  );
}

/** A problem as it stands in one of its phases, with where that phase sits among them. */
export type PhasedProblem = Problem & {
  /** 0 for the first phase. */
  phaseIndex: number;
  /** 1 for a problem without later phases. */
  phaseCount: number;
};

/**
 * The problem as it stands in phase `index` (0 is the first): that phase's story, scenarios, targets,
 * hints, reference solutions and guide, with its traffic in the starting design, so the problem's
 * locks expect the new rates. The first phase is the problem itself. An index past the last phase
 * gives the last.
 */
export function problemPhase(problem: Problem, index: number): PhasedProblem {
  const phaseCount = problem.phases.length + 1;
  const phaseIndex = Math.max(0, Math.min(index, phaseCount - 1));
  if (phaseIndex === 0) return { ...problem, phaseIndex, phaseCount };
  const phase = problem.phases[phaseIndex - 1]!;
  // Traffic accumulates: a later phase keeps the rates earlier phases set unless it sets its own.
  const traffic = Object.assign({}, ...problem.phases.slice(0, phaseIndex).map((p) => p.traffic)) as Record<
    string,
    number
  >;
  return {
    ...problem,
    story: phase.story,
    startingDesign: withTraffic(problem.startingDesign, traffic),
    visibleScenario: phase.visibleScenario,
    hiddenScenarios: phase.hiddenScenarios,
    targets: phase.targets,
    hints: phase.hints,
    referenceSolutions: phase.referenceSolutions,
    guide: phase.guide,
    phaseIndex,
    phaseCount,
  };
}

/** The design with these clients nodes' request rates (by id) set. */
export function withTraffic<D extends { nodes: readonly unknown[] }>(
  design: D,
  traffic: Record<string, number>,
): D {
  return {
    ...design,
    nodes: design.nodes.map((node) => {
      const n = node as { id: string; type: string };
      return n.type === "clients" && traffic[n.id] !== undefined
        ? { ...n, requestsPerSecond: traffic[n.id] }
        : node;
    }),
  };
}

/** The name of a problem's phase: the first phase's `phaseTitle`, or a later phase's title. */
export function phaseTitle(problem: Problem, index: number): string | undefined {
  return index === 0 ? problem.phaseTitle : problem.phases[index - 1]?.title;
}

function setByProblem(nodeId: string, fields: string[]): string {
  return `${nodeId}: ${fields.join(", ")} ${fields.length === 1 ? "is" : "are"} set by the problem`;
}

/** What a node's settings are, without where it sits on the canvas. */
function settings(node: Node): Record<string, unknown> {
  const { position: _position, ...rest } = node;
  return rest;
}

/**
 * Settings that say how long work, a trip or a machine's start takes, how many requests a server can have
 * open, and how long the windows are that results are asked for. They describe the problem's situation rather
 * than the design, so every problem fixes them: otherwise typing a faster server would solve any problem.
 */
const WORK_SETTINGS: ReadonlySet<string> = new Set([
  "serviceTime",
  "maxInProgress",
  "readTime",
  "writeTime",
  "lookupTime",
  "searchTime",
  "indexTime",
  "responseTime",
  "edgeRoundTripMs",
  "overheadMs",
  "networkRoundTripMs",
  "windowSeconds",
  "startupSeconds",
  "rowLockMs",
]);

/**
 * Whether a setting of a component of this kind describes how work goes rather than a design choice (see
 * `WORK_SETTINGS`); every problem fixes these. Where the users are is one too, since it decides how far
 * they travel, while where a region runs is the design's choice; so is how late their events come.
 */
export function isWorkSetting(field: string, type: Node["type"]): boolean {
  return (
    WORK_SETTINGS.has(field) ||
    (type === "clients" && ["location", "lateShare", "lateBySeconds"].includes(field))
  );
}

/**
 * How long work takes on a component of this kind added to the problem: as on the starting design's
 * first one, or on the reference solutions' when it starts without any, those of every phase included,
 * so a component added in one phase keeps to the rules of the next. Empty when none has one.
 */
export function workSettings(problem: Problem, type: Node["type"]): Partial<Node> {
  const designs = [
    problem.startingDesign,
    ...problem.referenceSolutions,
    ...problem.phases.flatMap((phase) => phase.referenceSolutions),
  ];
  const node = designs.flatMap((design) => design.nodes).find((n) => n.type === type);
  return Object.fromEntries(Object.entries(node ?? {}).filter(([field]) => isWorkSetting(field, type)));
}

/** The times a problem sets for a component: its own in the starting design, or its kind's when added. */
function timesFor(problem: Problem, node: Node): Partial<Node> {
  const own = problem.startingDesign.nodes.find((n) => n.id === node.id && n.type === node.type);
  return own
    ? Object.fromEntries(Object.entries(own).filter(([field]) => isWorkSetting(field, node.type)))
    : workSettings(problem, node.type);
}

/** The design with every component's work taking as long as the problem says, such as an older saved one. */
export function withWorkSettings(problem: Problem, design: Design): Design {
  return { ...design, nodes: design.nodes.map((node) => ({ ...node, ...timesFor(problem, node) }) as Node) };
}

/**
 * The problem's rules a design breaks, in plain words: components the problem has not unlocked,
 * locked nodes or settings that were removed or changed from the starting design, and work made to
 * take another time than the problem sets. Empty when it keeps to the rules.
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
  for (const node of design.nodes) {
    const lock = problem.locks.find((l) => l.node === node.id);
    const changed = Object.entries(timesFor(problem, node))
      // Settings the problem locks by name are reported with its locks below.
      .filter(([field]) => !(lock && (!lock.fields || lock.fields.includes(field))))
      .filter(([field, value]) => JSON.stringify(settings(node)[field]) !== JSON.stringify(value))
      .map(([field]) => field);
    if (changed.length > 0) violations.push(setByProblem(node.id, changed));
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
    if (changed.length > 0) violations.push(setByProblem(lock.node, changed));
  }
  // A DNS prefers its targets in the order of its connections, so the problem's order is part of the problem.
  for (const node of problem.startingDesign.nodes) {
    if (node.type !== "dns") continue;
    const targetsIn = (d: Pick<Design, "edges">) =>
      d.edges.filter((edge) => edge.from === node.id).map((edge) => edge.to);
    const given = targetsIn(problem.startingDesign);
    const kept = targetsIn(design).filter((to) => given.includes(to));
    if (kept.join() !== given.filter((to) => kept.includes(to)).join()) {
      violations.push(
        `${node.id}: the order of the regions it sends users to is set by the problem: ${given.join(", then ")}`,
      );
    }
  }
  return violations;
}

/**
 * Where requests miss a component the problem sets (a locked node other than clients), such as a
 * database it fixes: the component is cut off altogether, or a server or worker that takes requests
 * does not lead to it while every one in the reference solutions does. Such a server would answer
 * without doing its work, which looks fast and never fails. The same goes for a server or worker the
 * problem sets that leads to a database in every reference solution, whichever database that is, and to
 * none here. A database the design adds must also be reached by users who write, if there are any, or it would
 * stay empty and still answer. Check solution reports these. The editor does not prevent them, since a design is
 * incomplete while it is being built.
 */
export function unreachedNodes(problem: Problem, design: Design): string[] {
  const users = design.nodes.filter((node) => node.type === "clients").map((node) => node.id);
  const reached = reachedFrom(design, users);
  /** Whether every node of this kind in the reference solutions leads to `target`. */
  const always = (type: Node["type"], target: string) => {
    const ofKind = problem.referenceSolutions.flatMap((solution) =>
      solution.nodes.filter((n) => n.type === type).map((n) => reachedFrom(solution, [n.id]).has(target)),
    );
    return ofKind.length > 0 && ofKind.every(Boolean);
  };
  const usesDatabase = (d: Design, id: string) => {
    const found = reachedFrom(d, [id]);
    return d.nodes.some((n) => (n.type === "database" || n.type === "nosql_database") && found.has(n.id));
  };
  const cutOff = new Set<string>();
  const missed = problem.locks.flatMap(({ node: id }) => {
    const set = design.nodes.find((node) => node.id === id);
    if (!set || set.type === "clients") return [];
    if (!reached.has(id))
      return [`${id}: is set by the problem, so requests must reach it; connect it into the design`];
    return (["server", "worker"] as const)
      .filter((type) => type !== set.type && always(type, id))
      .flatMap((type) => design.nodes.filter((node) => node.type === type && reached.has(node.id)))
      .filter((node) => !reachedFrom(design, [node.id]).has(id))
      .map((node) => {
        cutOff.add(node.id);
        return `${node.id}: answers without using ${id}; connect it, so it does the same work`;
      });
  });
  const withoutData = design.nodes.filter(
    (node) =>
      (node.type === "server" || node.type === "worker") &&
      problem.locks.some((lock) => lock.node === node.id) &&
      reached.has(node.id) &&
      !cutOff.has(node.id) &&
      problem.referenceSolutions.every((solution) => usesDatabase(solution, node.id)) &&
      !usesDatabase(design, node.id),
  );
  const cut = [
    ...missed,
    ...withoutData.map(
      (node) => `${node.id}: answers without using a database; connect it, so it does the same work`,
    ),
  ];
  // Something cut off can also be why a store gets no writes, so that is named first and alone.
  if (cut.length > 0) return cut;
  // A store the design adds starts empty. When some users write, what is read from it has to come from them.
  const writers = design.nodes.filter((n) => n.type === "clients" && n.writeShare > 0).map((n) => n.id);
  const written = reachedFrom(design, writers);
  const empty = design.nodes.filter(
    (node) =>
      (node.type === "database" || node.type === "nosql_database") &&
      !problem.startingDesign.nodes.some(({ id }) => id === node.id) &&
      writers.length > 0 &&
      reached.has(node.id) &&
      !written.has(node.id),
  );
  return empty.map((node) => `${node.id}: is read, but nothing is ever written to it; connect what fills it`);
}
