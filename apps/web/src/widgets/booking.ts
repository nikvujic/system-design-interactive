/**
 * Two fans try to book the same last seat at the same moment. How the booking service writes the
 * booking decides whether both are told they have it.
 */
export type Approach = "checkThenInsert" | "uniqueConstraint" | "conditionalUpdate";

export interface BookingStep {
  by: "A" | "B";
  action: string;
  /** Who the database says holds seat 7 after this step. */
  holders: ("A" | "B")[];
  note?: string;
}

/** The two bookings as the database would order them under each approach. */
export function playBooking(approach: Approach): BookingStep[] {
  switch (approach) {
    case "checkThenInsert":
      return [
        { by: "A", action: "checks seat 7: no booking yet", holders: [] },
        { by: "B", action: "checks seat 7: no booking yet", holders: [] },
        { by: "A", action: "inserts a booking for seat 7 and tells fan A it is theirs", holders: ["A"] },
        {
          by: "B",
          action: "inserts a booking for seat 7 and tells fan B it is theirs",
          holders: ["A", "B"],
          note: "B's check happened before A's insert, so both saw a free seat: a double booking.",
        },
      ];
    case "uniqueConstraint":
      return [
        { by: "A", action: "checks seat 7: no booking yet", holders: [] },
        { by: "B", action: "checks seat 7: no booking yet", holders: [] },
        { by: "A", action: "inserts a booking for seat 7 and tells fan A it is theirs", holders: ["A"] },
        {
          by: "B",
          action: "tries to insert a booking for seat 7: refused, seat 7 already has one",
          holders: ["A"],
          note: "A unique index on the seat lets the database refuse the second booking, however the checks interleaved. B shows fan B that the seat is gone.",
        },
      ];
    case "conditionalUpdate":
      return [
        {
          by: "A",
          action: "UPDATE seats SET holder = A WHERE id = 7 AND holder IS NULL: 1 row changed",
          holders: ["A"],
        },
        {
          by: "B",
          action: "UPDATE seats SET holder = B WHERE id = 7 AND holder IS NULL: 0 rows changed",
          holders: ["A"],
          note: "The check and the write are one statement, so there is no gap between them. B sees that no row changed and tells fan B the seat is gone.",
        },
      ];
  }
}

/** Whether the seat ended up promised to more than one fan. */
export function doubleBooked(steps: readonly BookingStep[]): boolean {
  return (steps.at(-1)?.holders.length ?? 0) > 1;
}
