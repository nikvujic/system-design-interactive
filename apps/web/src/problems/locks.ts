import type { Node, Problem } from "@sdi/schema";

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

/** Whether a setting of a node is set by the problem. */
export function isSettingLocked(problem: Problem | undefined, nodeId: string, field: string): boolean {
  const lock = nodeLock(problem, nodeId);
  return lock === "node" || lock?.includes(field) === true;
}

/** Whether replacing `before` with `after` leaves every setting the problem locks as it was. */
export function keepsLocks(problem: Problem | undefined, before: Node, after: Node): boolean {
  const fields = new Set([...Object.keys(before), ...Object.keys(after)]);
  fields.delete("position");
  return [...fields].every(
    (field) =>
      !isSettingLocked(problem, before.id, field) ||
      JSON.stringify((before as Record<string, unknown>)[field]) ===
        JSON.stringify((after as Record<string, unknown>)[field]),
  );
}
