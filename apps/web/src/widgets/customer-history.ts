/**
 * A table of customers beside a table of their orders, after one customer moved to another country. The move is
 * stored either by overwriting the customer's row, or by ending it and adding a new one. In the second case an
 * order points to the row that was valid when it was placed.
 */
export type Storage = "overwrite" | "versions";
/** Which country an order counts for: where its customer lived when it was placed, or where they live now. */
export type Question = "atSale" | "now";
export type Country = "Serbia" | "Germany";

export interface CustomerRow {
  key: number;
  name: string;
  country: Country;
  /** The last day the row was valid, or `undefined` while it is. */
  until?: string;
}

/** Every version of each customer, oldest first. Ana moved on 1 March. */
const VERSIONS: CustomerRow[] = [
  { key: 1, name: "Ana", country: "Serbia", until: "28 Feb" },
  { key: 2, name: "Ana", country: "Germany" },
  { key: 3, name: "Bo", country: "Germany" },
];

export interface Order {
  month: string;
  name: string;
  amount: number;
  /** The customer's row that was valid when the order was placed. */
  customerKey: number;
}

export const ORDERS: Order[] = [
  { month: "January", name: "Ana", amount: 40, customerKey: 1 },
  { month: "January", name: "Bo", amount: 30, customerKey: 3 },
  { month: "February", name: "Ana", amount: 60, customerKey: 1 },
  { month: "March", name: "Ana", amount: 50, customerKey: 2 },
  { month: "March", name: "Bo", amount: 20, customerKey: 3 },
];

/** The rows of the customer table. Overwriting leaves only what is true now. */
export function customerRows(storage: Storage): CustomerRow[] {
  return storage === "versions" ? VERSIONS : VERSIONS.filter((row) => row.until === undefined);
}

/** Total sales per country as the stored rows give them, and whether that answers the question. */
export function salesByCountry(
  storage: Storage,
  question: Question,
): { totals: Record<Country, number>; right: boolean } {
  const rows = customerRows(storage);
  const totals: Record<Country, number> = { Serbia: 0, Germany: 0 };
  for (const order of ORDERS) {
    const then = rows.find((row) => row.key === order.customerKey);
    const now = rows.find((row) => row.name === order.name && row.until === undefined)!;
    // Without a row from back then, the current one is all there is to join to.
    totals[(question === "atSale" && then ? then : now).country] += order.amount;
  }
  return { totals, right: question === "now" || storage === "versions" };
}
