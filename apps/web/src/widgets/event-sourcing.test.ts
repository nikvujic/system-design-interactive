import { describe, expect, it } from "vitest";
import {
  type Account,
  balanceAfter,
  deposit,
  emptyView,
  newAccount,
  updateView,
  withdraw,
} from "./event-sourcing";

const play = (...steps: ((account: Account) => Account)[]) =>
  steps.reduce((account, step) => step(account), newAccount());
const put = (amount: number) => (account: Account) => deposit(account, amount);
const take = (amount: number) => (account: Account) => withdraw(account, amount);

describe("an account kept as its events", () => {
  it("gets its balance by adding up the events, at any moment", () => {
    const { events } = play(put(100), take(30), put(50));
    expect(balanceAfter(events)).toBe(120);
    expect([0, 1, 2, 3].map((count) => balanceAfter(events, count))).toEqual([0, 100, 70, 120]);
  });

  it("decides from the events, not from the view, which may be behind", () => {
    // The view has not seen the first withdrawal and still shows 100.
    const account = play(put(100), updateView, take(80), take(80));
    expect(account.view).toMatchObject({ balance: 100, seen: 1 });
    expect(account.refused).toBe(true);
    expect(account.events).toHaveLength(2);
  });

  it("forgets a refused withdrawal once something else is done", () => {
    const refused = play(put(100), take(80), take(80));
    expect(updateView(refused).refused).toBe(false);
    expect(emptyView(refused).refused).toBe(false);
  });

  it("updates the view with the events it has not seen", () => {
    const account = play(put(100), take(30), updateView, take(20), updateView);
    expect(account.view).toEqual({ balance: 50, withdrawn: 50, seen: 3 });
  });

  it("can make the view again from the first event, with the same result", () => {
    const account = play(put(100), take(30), take(20), updateView);
    expect(emptyView(account).view).toEqual({ balance: 0, withdrawn: 0, seen: 0 });
    expect(updateView(emptyView(account)).view).toEqual(account.view);
  });
});
