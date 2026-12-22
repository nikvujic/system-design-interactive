import {
  canGoDown,
  type Design,
  type Lock,
  type Node,
  type Outage,
  type Problem,
  ProblemSchema,
  parseDesign,
  type Scenario,
  type Target,
  type TrafficEvent,
} from "@sdi/schema";
import { NODE_KIND } from "../design/node-kinds";
import { describeProblems } from "../design/simulation-design";
import { type CheckOutcome, resultHeadline } from "./result";

/** The ids of problems made in the app or opened from a file start with this, so they never clash with others. */
export const OWN_PROBLEM_PREFIX = "mine-";

/** What the author of a problem has decided so far. */
export interface ProblemDraft {
  /** The id the problem gets; making it again replaces the earlier version. */
  id: string;
  title: string;
  story: string;
  /** One hint a line. */
  hints: string;
  /** Shown after solving. */
  debrief: string;
  /** Topics, separated by commas. */
  concepts: string;
  difficulty: number;
  /** The design the learner starts from, which must miss a target. */
  starting?: Design;
  /** A design that meets every target, which proves that the problem can be solved. */
  solution?: Design;
  targets: Target[];
  /** Components of the starting design, besides the users, that the learner cannot change. */
  keep: string[];
  /** Whether every component can be added, rather than only the kinds in the two designs. */
  anyComponent: boolean;
  /** How many times the usual traffic a 20-second peak brings; 1 for no peak. */
  peak: number;
  /** Percent more traffic in a second scenario; 0 for none. */
  extraTraffic: number;
  /** A component that goes down, or slows down, for ten seconds of the check. */
  failure?: { node: string; slowerBy?: number };
}

export const emptyDraft = (id: string): ProblemDraft => ({
  id,
  title: "",
  story: "",
  hints: "",
  debrief: "",
  concepts: "",
  difficulty: 3,
  targets: [],
  keep: [],
  anyComponent: false,
  peak: 1,
  extraTraffic: 10,
});

/** The check: a minute with a warm-up, a peak and a failure that begins with the peak. */
const DURATION_SECONDS = 60;
const WARMUP_SECONDS = 10;
const PEAK = { from: 25, to: 45 };
const FAILURE = { atSeconds: 25, durationSeconds: 10 };

/** The components of a design that a check can take down or slow down. */
export const failureChoices = (design: Design): string[] => design.nodes.filter(canGoDown).map((n) => n.id);

/** The problem a draft describes, or what the author still has to do, in the order the form asks for it. */
export function problemFromDraft(
  draft: ProblemDraft,
): { ok: true; problem: Problem } | { ok: false; missing: string[] } {
  const { starting, solution, failure } = draft;
  const missing: string[] = [];
  if (!draft.title.trim()) missing.push("Give it a title");
  if (!draft.story.trim()) missing.push("Write the brief");
  if (!starting) missing.push("Choose a starting design");
  else if (!starting.nodes.some((node) => node.type === "clients"))
    missing.push("The starting design needs clients, who send the traffic");
  if (!solution) missing.push("Choose a solution");
  if (draft.targets.length === 0) missing.push("Set at least one target");
  if (failure && starting && !failureChoices(starting).includes(failure.node))
    missing.push(`Choose what fails again: "${failure.node}" is not in the starting design`);
  const solved = solution && parseDesign(solution);
  if (solution && solved && !solved.ok)
    missing.push(
      ...describeProblems(solution, solved.errors).map((text) => `The solution can't run: ${text}`),
    );
  if (missing.length > 0 || !starting || !solved?.ok) return { ok: false, missing };

  const usual = scenario(starting, draft, 1);
  const result = ProblemSchema.safeParse({
    id: draft.id,
    version: 1,
    title: draft.title.trim(),
    track: "own",
    difficulty: draft.difficulty,
    concepts: lines(draft.concepts, ",").length > 0 ? lines(draft.concepts, ",") : ["practice"],
    unlockedComponents: unlocked(draft, [starting, solved.design]),
    story: draft.story.trim(),
    startingDesign: withoutTargets(starting),
    locks: locks(starting, draft),
    visibleScenario: usual,
    hiddenScenarios:
      draft.extraTraffic > 0
        ? [
            {
              ...scenario(starting, draft, 1 + draft.extraTraffic / 100),
              name: `the same with ${draft.extraTraffic}% more traffic`,
            },
          ]
        : [],
    targets: draft.targets,
    hints: lines(draft.hints, "\n"),
    referenceSolutions: [withoutTargets(solved.design)],
    debrief: draft.debrief.trim() || NO_NOTES,
  });
  return result.success
    ? { ok: true, problem: result.data }
    : { ok: false, missing: result.error.issues.map((issue) => issue.message) };
}

const NO_NOTES = "The author of this problem left no notes about its solution.";

/**
 * The draft that makes this problem, to edit it, or `undefined` when the form cannot hold it exactly: one
 * written by hand can have phases, a guide or another kind of check, which editing here would lose.
 */
export function draftFromProblem(problem: Problem): ProblemDraft | undefined {
  const starting = problem.startingDesign;
  const [solution] = problem.referenceSolutions;
  const users = starting.nodes.filter((node) => node.type === "clients");
  // The busiest users, whose rates lose the least to rounding.
  const busiest = users.reduce<(typeof users)[number] | undefined>(
    (best, node) => (best && best.requestsPerSecond >= node.requestsPerSecond ? best : node),
    undefined,
  );
  if (!busiest) return undefined;
  const timesAt = (events: readonly TrafficEvent[] | undefined, atSeconds: number) => {
    const event = events?.find((e) => e.clients === busiest.id && e.atSeconds === atSeconds);
    return event ? event.requestsPerSecond / busiest.requestsPerSecond : 1;
  };
  const [outage] = problem.visibleScenario.outages;
  const fixed = problem.locks.filter((lock) => !lock.fields).map((lock) => lock.node);
  const draft: ProblemDraft = {
    id: problem.id,
    title: problem.title,
    story: problem.story,
    hints: problem.hints.join("\n"),
    debrief: problem.debrief === NO_NOTES ? "" : problem.debrief,
    concepts: problem.concepts.join(", "),
    difficulty: problem.difficulty,
    starting,
    solution,
    targets: problem.targets,
    keep: fixed.filter((id) => !users.some((node) => node.id === id)),
    anyComponent: problem.unlockedComponents.length === Object.keys(NODE_KIND).length - 1,
    peak: Math.round(timesAt(problem.visibleScenario.events, PEAK.from)),
    extraTraffic: Math.round((timesAt(problem.hiddenScenarios[0]?.events, 0) - 1) * 100),
    ...(outage && {
      failure: { node: outage.node, ...(outage.slowerBy && { slowerBy: outage.slowerBy }) },
    }),
  };
  return makes(draft, problem) ? draft : undefined;
}

/** Whether a draft makes exactly this problem. */
export function makes(draft: ProblemDraft, problem: Problem): boolean {
  const made = problemFromDraft(draft);
  return made.ok && sorted(made.problem) === sorted(problem);
}

/** JSON with the fields of every object in order, so two equal values give the same text. */
const sorted = (value: unknown) =>
  JSON.stringify(value, (_key, part: unknown) =>
    typeof part === "object" && part !== null && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part,
  );

/** Whether anything was put into a draft that starting another would lose. */
export const hasContent = (draft: ProblemDraft) =>
  Boolean(draft.title.trim() || draft.story.trim() || draft.starting || draft.solution);

const lines = (text: string, separator: string) =>
  text
    .split(separator)
    .map((line) => line.trim())
    .filter(Boolean);

/** The problem has targets of its own, so the ones its author tried the design with stay behind. */
function withoutTargets({ targets: _targets, ...design }: Design): Design {
  return design;
}

/** The kinds a learner can add. The users come with the problem, so clients are never among them. */
function unlocked(draft: ProblemDraft, designs: Design[]): Node["type"][] {
  const kinds = draft.anyComponent
    ? (Object.keys(NODE_KIND) as Node["type"][])
    : [...new Set(designs.flatMap((design) => design.nodes.map((node) => node.type)))];
  return kinds.filter((kind) => kind !== "clients");
}

function locks(starting: Design, { keep, failure }: ProblemDraft): Lock[] {
  return starting.nodes.flatMap((node): Lock[] => {
    if (node.type === "clients" || keep.includes(node.id)) return [{ node: node.id }];
    if (node.id !== failure?.node) return [];
    // Its settings stay free, but a design without it, or a database split so that it cannot go down whole,
    // would pass by avoiding the failure.
    return [{ node: node.id, fields: node.type === "database" ? ["id", "type", "shards"] : ["id", "type"] }];
  });
}

/** The minute the check plays, at `times` the users' own traffic. */
function scenario(starting: Design, { peak, failure }: ProblemDraft, times: number): Partial<Scenario> {
  const clients = starting.nodes.filter((node) => node.type === "clients");
  const allAt = (atSeconds: number, factor: number): Partial<TrafficEvent>[] =>
    clients.map((node) => ({
      atSeconds,
      clients: node.id,
      requestsPerSecond: Math.min(1_000_000, Number((node.requestsPerSecond * factor).toFixed(2))),
    }));
  const events = [
    ...(times === 1 ? [] : allAt(0, times)),
    ...(peak === 1 ? [] : [...allAt(PEAK.from, times * peak), ...allAt(PEAK.to, times)]),
  ];
  const outages: Partial<Outage>[] = failure ? [{ ...failure, ...FAILURE }] : [];
  const parts = [
    "a minute of traffic",
    ...(peak === 1 ? [] : [`a peak of ${peak} times the usual`]),
    ...(failure
      ? [`${failure.node} ${failure.slowerBy ? `${failure.slowerBy} times slower` : "down"} for 10 seconds`]
      : []),
  ];
  return {
    name: parts.length === 1 ? parts[0]! : `${parts[0]} with ${parts.slice(1).join(" and ")}`,
    durationSeconds: DURATION_SECONDS,
    warmupSeconds: WARMUP_SECONDS,
    events: events as TrafficEvent[],
    outages: outages as Outage[],
  };
}

/** One line of a problem's test: whether that design did what it should, and what happened. */
interface Finding {
  ok: boolean;
  text: string;
}

/**
 * Whether checking a problem's two designs shows that it works: the starting design must not pass, or there
 * would be nothing to solve, and the solution must, or it might have none.
 */
export function provenBy(
  start: CheckOutcome,
  solution: CheckOutcome,
): { proven: boolean; start: Finding; solution: Finding } {
  const startPassed = start.kind === "checked" && start.result.passed;
  const solved = solution.kind === "checked" && solution.result.passed;
  // The start sets the rules, so the only one it can break is that requests reach what the problem sets, which
  // is for the learner to connect. A check that stopped shows nothing.
  const startOk = !startPassed && start.kind !== "failed";
  return {
    proven: startOk && solved,
    start: {
      ok: startOk,
      text: startPassed
        ? "The starting design already meets every target, so there is nothing to solve. Tighten a target or add traffic."
        : `The starting design does not pass. ${why(start)}.`,
    },
    solution: {
      ok: solved,
      text: solved
        ? "Your solution meets every target in every scenario."
        : `Your solution does not pass. ${why(solution)}.`,
    },
  };
}

function why(outcome: CheckOutcome): string {
  switch (outcome.kind) {
    case "rules":
      return outcome.violations.join("; ");
    case "invalid":
      return `It can't run yet (${outcome.problems.join("; ")})`;
    case "failed":
      return outcome.message.replace(/\.$/, "");
    case "checked":
      return resultHeadline(outcome.result);
  }
}
