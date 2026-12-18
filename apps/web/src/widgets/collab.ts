/**
 * Two people editing the same text at the same moment. Each applies their own edit at once, sends it,
 * then receives the other's. Applied as sent, the other's edit may land in the wrong place, because
 * the text has already changed under it, and the two copies end up different. Operational
 * transformation adjusts the incoming edit for the edit already applied, so both copies converge.
 */
export type Op =
  | { kind: "insert"; at: number; text: string }
  | { kind: "delete"; at: number; length: number };

export interface Scenario {
  id: "differentPlaces" | "samePlace" | "deleteBefore";
  label: string;
  start: string;
  /** Ana's edit and Ben's edit, made at the same time on the same starting text. */
  ana: Op;
  ben: Op;
}

export const SCENARIOS: Scenario[] = [
  {
    id: "differentPlaces",
    label: "Typing in different places",
    start: "cat",
    ana: { kind: "insert", at: 3, text: "s" },
    ben: { kind: "insert", at: 0, text: "the " },
  },
  {
    id: "samePlace",
    label: "Typing at the same place",
    start: "cat",
    ana: { kind: "insert", at: 0, text: "big " },
    ben: { kind: "insert", at: 0, text: "fat " },
  },
  {
    id: "deleteBefore",
    label: "Deleting before the other's typing",
    start: "the black cat sat",
    ana: { kind: "delete", at: 4, length: 6 },
    ben: { kind: "insert", at: 13, text: "s" },
  },
];

export function apply(text: string, op: Op): string {
  return op.kind === "insert"
    ? text.slice(0, op.at) + op.text + text.slice(op.at)
    : text.slice(0, op.at) + text.slice(op.at + op.length);
}

/**
 * `op` adjusted to apply after `applied`, which happened at the same time. When both insert at the
 * same place, Ana's text goes first on both sides, so the copies agree. Deletes that overlap the
 * other edit are not covered; the scenarios do not need them.
 */
export function transform(op: Op, applied: Op, opIsAna: boolean): Op {
  if (applied.kind === "insert") {
    const before = applied.at < op.at || (applied.at === op.at && op.kind === "insert" && !opIsAna);
    return before ? { ...op, at: op.at + applied.text.length } : op;
  }
  if (applied.at < op.at) return { ...op, at: Math.max(applied.at, op.at - applied.length) };
  return op;
}

export interface Outcome {
  ana: string;
  ben: string;
  converged: boolean;
}

/** Each person applies their own edit, then the other's, as sent or transformed. */
export function edit(scenario: Scenario, transformed: boolean): Outcome {
  const { start, ana: anaOp, ben: benOp } = scenario;
  const ana = apply(apply(start, anaOp), transformed ? transform(benOp, anaOp, false) : benOp);
  const ben = apply(apply(start, benOp), transformed ? transform(anaOp, benOp, true) : anaOp);
  return { ana, ben, converged: ana === ben };
}
