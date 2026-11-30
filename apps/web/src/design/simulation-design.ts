import type { Design } from "@sdi/schema";
import { useState } from "react";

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
 * Returns `design`, but keeps returning the previous object while only node positions changed.
 * The simulation restarts when the design object it receives changes, so moving a node on the
 * canvas does not restart it; changing anything it simulates does.
 */
export function useSimulationDesign(design: Design): Design {
  const key = simulationKey(design);
  const [current, setCurrent] = useState({ key, design });
  if (current.key !== key) {
    // Storing a value from the previous render, as the React docs describe for derived state.
    setCurrent({ key, design });
    return design;
  }
  return current.design;
}
