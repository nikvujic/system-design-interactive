import { type Design, isWorkSetting, type Lesson, type Node, type Problem } from "@sdi/schema";

/**
 * What a problem fixes about a node: `"node"` when the whole node is set by the problem (it cannot be
 * removed or changed), the names of the fixed settings, or `undefined` when nothing is locked.
 */
export function nodeLock(
  problem: Problem | undefined,
  nodeId: string,
): "node" | readonly string[] | undefined {
  const lock = problem?.locks.find((l) => l.node === nodeId);
  if (!lock) return undefined;
  return lock.fields ?? "node";
}

/**
 * Whether a setting of a node is set by the problem: by one of its locks, or because it says how long
 * work takes, which every problem fixes on every component.
 */
export function isSettingLocked(
  problem: Problem | undefined,
  node: Pick<Node, "id" | "type">,
  field: string,
): boolean {
  if (problem && isWorkSetting(field, node.type)) return true;
  const lock = nodeLock(problem, node.id);
  return lock === "node" || lock?.includes(field) === true;
}

/** Whether replacing `before` with `after` leaves every setting the problem locks as it was. */
export function keepsLocks(problem: Problem | undefined, before: Node, after: Node): boolean {
  const fields = new Set([...Object.keys(before), ...Object.keys(after)]);
  fields.delete("position");
  return [...fields].every(
    (field) =>
      !isSettingLocked(problem, before, field) ||
      JSON.stringify((before as Record<string, unknown>)[field]) ===
        JSON.stringify((after as Record<string, unknown>)[field]),
  );
}

/**
 * Whether a node keeps its name: it comes with the open lesson or problem (its starting design, a
 * step's design or a task's example), whose steps and locks may refer to it by name. Components the
 * learner adds, and everything in the sandbox, can be renamed.
 */
export function keepsName(source: Lesson | Problem | undefined, nodeId: string): boolean {
  if (!source) return false;
  const steps = "guide" in source ? source.guide : source.steps;
  const designs: (Design | undefined)[] = [
    source.startingDesign,
    ...steps.flatMap((step) => [step.design, step.task?.example]),
  ];
  return designs.some((design) => design?.nodes.some((node) => node.id === nodeId));
}
