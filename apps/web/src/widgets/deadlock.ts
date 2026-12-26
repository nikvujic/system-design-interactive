/** Which account a transfer locks first: the one it takes money from, or the one with the lower number. */
export type LockOrder = "asWritten" | "lowerFirst";
type Transfer = "X" | "Y";

export interface LockStep {
  by: Transfer | "Database";
  action: string;
  /** Who holds the lock on account 1 and on account 2 after the step. */
  held: Record<1 | 2, Transfer | undefined>;
}

/** The accounts each transfer needs, from the one it takes money from to the one that gets it. */
const ACCOUNTS: Record<Transfer, [1 | 2, 1 | 2]> = { X: [1, 2], Y: [2, 1] };

/**
 * Two transfers in opposite directions, taking turns. Each locks its accounts one after the other and gives both
 * back when it is done. If both wait for each other, the database ends Y, and X goes on.
 */
export function playTransfers(order: LockOrder): LockStep[] {
  const steps: LockStep[] = [];
  const held: LockStep["held"] = { 1: undefined, 2: undefined };
  const waiting = new Set<Transfer>();
  let running: Transfer[] = ["X", "Y"];
  const record = (by: LockStep["by"], action: string) => steps.push({ by, action, held: { ...held } });
  const release = (transfer: Transfer) => {
    for (const account of [1, 2] as const) if (held[account] === transfer) held[account] = undefined;
    running = running.filter((other) => other !== transfer);
    waiting.clear();
  };
  while (running.length > 0) {
    for (const transfer of [...running]) {
      if (!running.includes(transfer) || waiting.has(transfer)) continue;
      const needs = order === "lowerFirst" ? ([1, 2] as const) : ACCOUNTS[transfer];
      const next = needs.find((account) => held[account] !== transfer);
      if (next === undefined) {
        release(transfer);
        record(transfer, "saves both changes and gives its locks back");
      } else if (held[next] === undefined) {
        held[next] = transfer;
        record(transfer, `locks account ${next}`);
      } else {
        waiting.add(transfer);
        record(transfer, `needs account ${next} and waits for ${held[next]}`);
      }
    }
    if (waiting.size === 2) {
      release("Y");
      record("Database", "sees that they wait for each other, and ends Y");
    }
  }
  return steps;
}

/** Whether the database had to end one of the two. */
export const deadlocked = (steps: LockStep[]) => steps.some((step) => step.by === "Database");
