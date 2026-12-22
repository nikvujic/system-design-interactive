import { type Design, parseDesign } from "@sdi/schema";
import { useMemo, useState } from "react";

/**
 * A key for what a run is built from: everything in the design except where nodes sit on the canvas
 * and how much traffic the clients send. A change to the key starts a new run; traffic changes apply
 * to the running simulation instead (see `trafficRates`).
 */
export function simulationKey(design: Design): string {
  return JSON.stringify({
    ...design,
    // Annotations and the links between them are only drawn, and targets only checked, never simulated.
    annotations: undefined,
    links: undefined,
    targets: undefined,
    nodes: design.nodes.map(({ position: _position, ...node }) =>
      node.type === "clients" ? { ...node, requestsPerSecond: undefined } : node,
    ),
  });
}

/** Each clients node's request rate, by node id. */
export function trafficRates(design: Design): Record<string, number> {
  return Object.fromEntries(
    design.nodes.flatMap((node) => (node.type === "clients" ? [[node.id, node.requestsPerSecond]] : [])),
  );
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
  /** The clients' current request rates, by node id; the same object while they do not change. */
  rates: Record<string, number>;
}

/**
 * Checks the edited design with the same rules as everywhere else (`parseDesign`). While only node
 * positions or traffic rates change, `runnable` stays the same object: the simulation restarts when
 * that object changes, so moving a node or changing traffic does not restart it, and changing
 * anything else it simulates does. Traffic reaches the running simulation through `rates`.
 */
export function useCheckedDesign(design: Design): CheckedDesign {
  const parsed = useMemo(() => parseDesign(design), [design]);
  const key = parsed.ok ? simulationKey(parsed.design) : undefined;
  const [current, setCurrent] = useState({ key, runnable: parsed.ok ? parsed.design : undefined });
  const ratesKey = JSON.stringify(trafficRates(design));
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rates are recomputed only when their values change.
  const rates = useMemo(() => trafficRates(design), [ratesKey]);
  const problems = parsed.ok ? [] : describeProblems(design, parsed.errors);
  if (current.key !== key) {
    // Storing a value from the previous render, as the React docs describe for derived state.
    const next = { key, runnable: parsed.ok ? parsed.design : undefined };
    setCurrent(next);
    return { runnable: next.runnable, problems, rates };
  }
  return { runnable: current.runnable, problems, rates };
}
