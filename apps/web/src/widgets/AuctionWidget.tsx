import { useState } from "react";
import { type Bid, OPENING, playBids, START_PRICE, STEP } from "./auction";

const BIDDERS = ["Ana", "Ben", "Cleo"];
const MAXIMUMS = [30, 50, 80];
/** Rows the table has room for; after that, start again. */
const MOST_BIDS = 8;

/** Bids placed one after another in an auction with automatic bidding, and the price after each. */
export function AuctionWidget() {
  const [bids, setBids] = useState<(Bid & { id: number })[]>([]);
  const played = playBids(bids);
  const now = played.at(-1)?.after ?? OPENING;
  return (
    <div className="widget">
      {BIDDERS.map((bidder) => (
        <div key={bidder} className="geo-places">
          <span className="caption">{bidder} would pay up to</span>
          {MAXIMUMS.map((max) => (
            <button
              key={max}
              type="button"
              className="btn"
              disabled={bids.length >= MOST_BIDS}
              onClick={() => setBids([...bids, { id: bids.length, bidder, max }])}
            >
              ${max}
            </button>
          ))}
        </div>
      ))}
      <div className="figure-table">
        <table>
          <thead>
            <tr>
              <th scope="col">Bid</th>
              <th scope="col">Price after it</th>
              <th scope="col">Leading</th>
            </tr>
          </thead>
          <tbody>
            {played.map((bid, i) => (
              <tr key={bids[i]!.id}>
                <td>
                  {bid.bidder}, up to ${bid.max}
                </td>
                <td className="mono">${bid.after.price}</td>
                <td className={bid.accepted ? undefined : "bad"}>
                  {bid.after.leader ?? "nobody"}
                  {!bid.accepted && " · bid refused"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="widget-verdict" role="status">
        {now.leader
          ? `${now.leader} leads at $${now.price}.`
          : `No bids yet. Opening price: $${START_PRICE}.`}
      </p>
      <button type="button" className="btn" disabled={bids.length === 0} onClick={() => setBids([])}>
        Start again
      </button>
      <p className="hint">
        The site bids for each person, ${STEP} more than the next highest. Nobody sees another's maximum.
      </p>
    </div>
  );
}
