import { type Bottleneck, type CheckResult, checkDesign } from "@sdi/engine";
import { type Design, type Problem, parseDesign, ruleViolations, unreachedNodes } from "@sdi/schema";
import { describeProblems } from "../design/simulation-design";
import { TARGET_LABEL } from "./targets";

/**
 * What Check solution found, as the result sheet shows it: the design broke the problem's rules, could
 * not run, or was checked (passing or not).
 */
export type CheckOutcome =
  | { kind: "rules"; violations: string[] }
  | { kind: "invalid"; problems: string[] }
  | { kind: "checked"; result: CheckResult }
  /** The check itself could not finish, such as a worker that failed to load. */
  | { kind: "failed"; message: string };

/** The result's headline: which targets missed, and in which scenarios. */
export function resultHeadline(result: CheckResult): string {
  if (result.passed) return "Every target met in every scenario";
  const failed = result.scenarios.filter((scenario) => !scenario.passed);
  const missed = [
    ...new Set(failed.flatMap((s) => s.targets.filter((t) => !t.met).map((t) => TARGET_LABEL[t.metric]))),
  ];
  const what =
    missed.length === 1 ? `${missed[0]} misses its target` : `${missed.join(" and ")} miss their targets`;
  const where =
    failed.length === result.scenarios.length
      ? "in every scenario"
      : `in ${failed.map((s) => s.name.toLowerCase()).join(" and ")}`;
  return `${what} ${where}`;
}

/** The bottleneck in one plain sentence, naming the node and the evidence. */
export function describeBottleneck(bottleneck: Bottleneck): string {
  const busy = `${Math.round(bottleneck.utilization * 100)}% busy`;
  switch (bottleneck.kind) {
    case "rejecting":
      // A node without cores, such as an API gateway at its rate limit, refuses by rule, not for lack of room.
      if (bottleneck.utilization === 0) return `${bottleneck.nodeId} turned requests away, so they failed.`;
      return `${bottleneck.nodeId} turned requests away (${busy}): it had no room left for them, so they failed.`;
    case "crashed":
      return `${bottleneck.nodeId} went down, or one of its machines did, and requests that needed it failed.`;
    case "saturated":
      return `${bottleneck.nodeId} was ${busy}, so requests waited in its queue and the slowest ones took much longer.`;
    case "locked":
      return `${bottleneck.nodeId} had room to spare (${busy}), but many writes waited for the same row, which takes one write at a time. Each held a connection while it waited.`;
    case "failing":
      return `${bottleneck.nodeId} failed some calls, or took longer than its callers wait, so the work that made them failed.`;
    case "behind":
      return `${bottleneck.nodeId} fell behind: work arrived there faster than it was taken, so it waited longer and longer.`;
    case "busy":
      return `${bottleneck.nodeId} was ${busy}, the busiest component; requests start queueing there first.`;
    case "closes_early":
      return `${bottleneck.nodeId} published its counts before many late events had come, so it dropped them. It was not short of room.`;
    case "closes_late":
      return `${bottleneck.nodeId} waits for late events longer than its results may take.`;
    case "starts_rarely":
      return `${bottleneck.nodeId}'s schedule leaves work waiting too long: what just misses a run waits for the next one, which must start first.`;
  }
}

/**
 * Checks a design against a problem, as Check solution does: first the problem's rules (including
 * that requests reach every component the problem sets), then whether the design can run at all, then
 * every scenario with every seed. It can take a second or two, so the
 * app runs it in a worker.
 */
export function runCheck(problem: Problem, design: Design): CheckOutcome {
  const violations = [...ruleViolations(problem, design), ...unreachedNodes(problem, design)];
  if (violations.length > 0) return { kind: "rules", violations };
  const parsed = parseDesign(design);
  if (!parsed.ok) return { kind: "invalid", problems: describeProblems(design, parsed.errors) };
  const scenarios = [problem.visibleScenario, ...problem.hiddenScenarios];
  return {
    kind: "checked",
    result: checkDesign(parsed.design, { scenarios, seeds: problem.seeds, targets: problem.targets }),
  };
}
