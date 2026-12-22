import { applyChange, type Design, type Node, type RecordedChange, type SharedRun } from "@sdi/schema";

/** Something that happens in a recorded run, as the viewer lists it. */
export interface Moment {
  /** Simulated seconds since the start. */
  seconds: number;
  text: string;
}

/** Traffic changes to the same users at most this far apart are one drag of a slider. */
const DRAG_GAP_SECONDS = 1;

/** What happens in a recorded run, in order and in plain words, with each drag of a slider as one moment. */
export function momentsOf(run: SharedRun): Moment[] {
  const moments: Moment[] = [];
  let design = run.design;
  let drag: { node: string; seconds: number } | undefined;
  for (const change of run.changes) {
    const seconds = change.at / 1_000_000;
    const text = describe(change, design);
    design = applyChange(design, change);
    const dragged =
      change.type === "traffic" && drag?.node === change.node && seconds - drag.seconds <= DRAG_GAP_SECONDS;
    drag = change.type === "traffic" ? { node: change.node, seconds } : undefined;
    if (dragged) moments[moments.length - 1]!.text = text;
    else moments.push({ seconds, text });
  }
  return moments;
}

/** The design as it was at a moment of a recorded run, with the changes made until then. */
export function designAt(run: SharedRun, seconds: number): Design {
  return run.changes.filter((change) => change.at <= seconds * 1_000_000).reduce(applyChange, run.design);
}

function describe(change: RecordedChange, before: Design): string {
  switch (change.type) {
    case "traffic":
      return `${change.node}: ${change.requestsPerSecond.toLocaleString("en-US")} requests a second`;
    case "outage":
      return change.down ? `${change.node} goes down` : `${change.node} is back`;
    case "slowdown":
      return change.factor === 1
        ? `${change.node} is back to normal speed`
        : `${change.node} takes ${change.factor} times as long`;
    case "settings":
      return change.nodes
        .map((node) =>
          describeSettings(
            before.nodes.find(({ id }) => id === node.id),
            node,
          ),
        )
        .join("; ");
  }
}

/** The settings that differ, with simple values written out: `api-1: cores 4 → 8`. */
function describeSettings(before: Node | undefined, after: Node): string {
  const was = (before ?? {}) as Record<string, unknown>;
  const changed = Object.entries(after)
    .filter(([field, value]) => field !== "position" && JSON.stringify(was[field]) !== JSON.stringify(value))
    .map(([field, value]) => {
      const name = field.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
      return typeof value === "object" ? name : `${name} ${String(was[field])} → ${String(value)}`;
    });
  return `${after.id}: ${changed.join(", ")}`;
}
