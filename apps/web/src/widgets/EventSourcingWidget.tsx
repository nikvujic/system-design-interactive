import { useState } from "react";
import {
  type Account,
  balanceAfter,
  deposit,
  emptyView,
  newAccount,
  updateView,
  withdraw,
} from "./event-sourcing";

/** The list has room for this many events. */
const ROOM = 8;
const opened = () => deposit(newAccount(), 100);

/**
 * A bank account stored as events, and a view made from them for the page. The learner adds events, looks at the
 * balance after any of them, and sees the view fall behind, catch up and be made again.
 */
export function EventSourcingWidget() {
  const [account, setAccount] = useState<Account>(opened);
  /** The event after which the balance is shown; the latest unless one is picked. */
  const [picked, setPicked] = useState<number>();
  const { events, view, refused } = account;
  const upTo = picked ?? events.length;
  const behind = events.length - view.seen;
  const full = events.length >= ROOM;
  const change = (next: Account) => {
    setAccount(next);
    setPicked(undefined);
  };
  return (
    <div className="widget">
      <div className="widget-buttons">
        <button type="button" className="btn" disabled={full} onClick={() => change(deposit(account, 50))}>
          Deposit $50
        </button>
        <button type="button" className="btn" disabled={full} onClick={() => change(withdraw(account, 80))}>
          Withdraw $80
        </button>
        <button
          type="button"
          className="btn"
          disabled={behind === 0}
          onClick={() => change(updateView(account))}
        >
          Update the view
        </button>
        <button
          type="button"
          className="btn"
          disabled={view.seen === 0}
          onClick={() => change(emptyView(account))}
        >
          Empty the view
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => change(opened())}>
          Start over
        </button>
      </div>
      <ol className="txn-timeline" aria-label="Events, oldest first">
        {events.map((event, i) => {
          const number = i + 1;
          return (
            <li key={number} className="txn-event">
              <span className="txn-who">{number}</span>
              <span className={number <= upTo ? "" : "faint"}>
                {event.kind === "deposited" ? "Deposited" : "Withdrawn"} ${event.amount}
              </span>
              <button
                type="button"
                className="link-button"
                aria-label={`Balance after event ${number}`}
                aria-pressed={upTo === number}
                onClick={() => setPicked(number)}
              >
                balance here
              </button>
            </li>
          );
        })}
      </ol>
      <div className="figure-table">
        <table>
          <thead>
            <tr>
              <th>Where from</th>
              <th>Balance</th>
              <th>Withdrawn in all</th>
              <th>Up to event</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>The events, added up</td>
              <td className="mono">${balanceAfter(events, upTo)}</td>
              <td className="mono faint">–</td>
              <td className="mono">{upTo}</td>
            </tr>
            <tr>
              <td>The page's view</td>
              <td className="mono">${view.balance}</td>
              <td className="mono">${view.withdrawn}</td>
              <td className="mono">{view.seen}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className={`widget-verdict ${refused || behind > 0 ? "bad" : "ok"}`} role="status">
        {refused
          ? `Withdrawal refused: the events add up to only $${balanceAfter(events)}, whatever the view shows.`
          : behind > 0
            ? `The view is ${behind} ${behind === 1 ? "event" : "events"} behind.`
            : "The view has seen every event."}
      </p>
    </div>
  );
}
