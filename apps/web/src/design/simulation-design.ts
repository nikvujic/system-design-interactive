import { type Design, parseDesign } from "@sdi/schema";
import { useMemo, useState } from "react";

/**
 * A key for what the simulation depends on: everything in the design except where nodes sit on
 * the canvas. Two designs with the same key simulate identically.
 */
export function simulationKey(design: Design): string {
  return JSON.stringify({
    ...design,
    nodes: design.nodes.map(({ position: _position, ...node }) => node),
  });
}

/**
 * Turns `parseDesign`'s messages into ones that name nodes instead of list positions:
 * `nodes[3]: ...` becomes `server-2: ...`.
 */
export function describeProblems(design: Design, errors: readonly string[]): string[] {
  if (design.nodes.length === 0)
    return ["The design is empty. Add Clients, then a Server, and connect them."];
  return errors.map((error) =>
    error
      .replace(/^nodes\[(\d+)\](\.\w+)?: /, (match, index: string) => {
        const node = design.nodes[Number(index)];
        return node ? `${node.id}: ` : match;
      })
      // Problems with the design as a whole need no location.
      .replace(/^(nodes|edges): /, ""),
  );
}

export interface CheckedDesign {
  /** The design to simulate, or `undefined` while it cannot run. */
  runnable: Design | undefined;
  /** What stops the design from running, in plain words; empty when it can run. */
  problems: string[];
}

/**
 * Checks the edited design with the same rules as everywhere else (`parseDesign`). While only node
 * positions change, `runnable` stays the same object: the simulation restarts when that object
 * changes, so moving a node does not restart it, and changing anything it simulates does.
 */
export function useCheckedDesign(design: Design): CheckedDesign {
  const parsed = useMemo(() => parseDesign(design), [design]);
  const key = parsed.ok ? simulationKey(parsed.design) : undefined;
  const [current, setCurrent] = useState({ key, runnable: parsed.ok ? parsed.design : undefined });
  if (current.key !== key) {
    // Storing a value from the previous render, as the React docs describe for derived state.
    const next = { key, runnable: parsed.ok ? parsed.design : undefined };
    setCurrent(next);
    return { runnable: next.runnable, problems: parsed.ok ? [] : describeProblems(design, parsed.errors) };
  }
  return { runnable: current.runnable, problems: parsed.ok ? [] : describeProblems(design, parsed.errors) };
}
