/** How two transactions that add to the same balance are kept from overwriting each other. */
export type Protection = "none" | "atomic" | "lock" | "version";

export interface TimelineEvent {
  /** Which transaction acts, or the database itself. */
  by: "A" | "B";
  /** What happens, in words. */
  action: string;
  /** The balance stored in the database after this event. */
  stored: number;
  /** Set when the event is where things go wrong, or where the protection steps in. */
  note?: string;
}

const START = 100;
/** Transaction A adds 50 and B adds 20, at the same moment: the right result is 170. */
export const EXPECTED_BALANCE = START + 50 + 20;

/**
 * The events of A (+50) and B (+20) running at the same moment, as the database would order them under
 * each protection, ending with the stored balance.
 */
export function interleave(protection: Protection): TimelineEvent[] {
  switch (protection) {
    case "none":
      return [
        { by: "A", action: "reads the balance: 100", stored: 100 },
        { by: "B", action: "reads the balance: 100", stored: 100 },
        { by: "A", action: "writes 100 + 50 = 150 and commits", stored: 150 },
        {
          by: "B",
          action: "writes 100 + 20 = 120 and commits",
          stored: 120,
          note: "B computed from the 100 it read earlier, so A's +50 is overwritten: a lost update.",
        },
      ];
    case "atomic":
      return [
        { by: "A", action: "asks the database to add 50: SET balance = balance + 50", stored: 150 },
        {
          by: "B",
          action: "asks the database to add 20: SET balance = balance + 20",
          stored: 170,
          note: "The database reads and writes in one step, so each addition starts from the current value.",
        },
      ];
    case "lock":
      return [
        { by: "A", action: "reads the balance and locks the row: 100", stored: 100 },
        {
          by: "B",
          action: "tries to read and lock the row, and waits",
          stored: 100,
          note: "The row is locked by A, so B cannot read it until A finishes.",
        },
        { by: "A", action: "writes 150, commits and releases the lock", stored: 150 },
        { by: "B", action: "gets the lock and reads 150", stored: 150 },
        { by: "B", action: "writes 150 + 20 = 170 and commits", stored: 170 },
      ];
    case "version":
      return [
        { by: "A", action: "reads the balance: 100, version 1", stored: 100 },
        { by: "B", action: "reads the balance: 100, version 1", stored: 100 },
        { by: "A", action: "writes 150 if still version 1: it is, so version 2", stored: 150 },
        {
          by: "B",
          action: "writes 120 if still version 1: it is version 2, so the write is refused",
          stored: 150,
          note: "Someone changed the row since B read it, so B's write is rejected instead of overwriting it.",
        },
        { by: "B", action: "starts again: reads 150, version 2", stored: 150 },
        { by: "B", action: "writes 170 if still version 2: it is, so version 3", stored: 170 },
      ];
  }
}
