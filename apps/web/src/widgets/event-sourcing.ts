export interface AccountEvent {
  kind: "deposited" | "withdrawn";
  amount: number;
}

/** What a page shows: made from the events, and as old as the last one it has seen. */
export interface View {
  balance: number;
  /** All withdrawals together. */
  withdrawn: number;
  /** How many events it is made from. */
  seen: number;
}

/** A bank account stored as what happened to it. Events are only ever added. */
export interface Account {
  events: AccountEvent[];
  view: View;
  /** Whether the last withdrawal was refused, as there was too little money. */
  refused: boolean;
}

const EMPTY: View = { balance: 0, withdrawn: 0, seen: 0 };

export const newAccount = (): Account => ({ events: [], view: EMPTY, refused: false });

/** The balance after the first `count` events, or after all of them. */
export const balanceAfter = (events: readonly AccountEvent[], count = events.length): number =>
  events
    .slice(0, count)
    .reduce((sum, { kind, amount }) => sum + (kind === "deposited" ? amount : -amount), 0);

export const deposit = (account: Account, amount: number): Account => ({
  ...account,
  events: [...account.events, { kind: "deposited", amount }],
  refused: false,
});

/** Withdraws only what the events say is there. The view is not asked, as it may be behind. */
export const withdraw = (account: Account, amount: number): Account =>
  balanceAfter(account.events) < amount
    ? { ...account, refused: true }
    : { ...account, events: [...account.events, { kind: "withdrawn", amount }], refused: false };

/** The view takes in the events it has not seen yet. */
export function updateView(account: Account): Account {
  const { events, view } = account;
  const fresh = events.slice(view.seen);
  const withdrawn = fresh.reduce((sum, { kind, amount }) => sum + (kind === "withdrawn" ? amount : 0), 0);
  return {
    ...account,
    view: {
      balance: view.balance + balanceAfter(fresh),
      withdrawn: view.withdrawn + withdrawn,
      seen: events.length,
    },
    refused: false,
  };
}

/** Empties the view, so that the next update makes it from the first event on. */
export const emptyView = (account: Account): Account => ({ ...account, view: EMPTY, refused: false });
