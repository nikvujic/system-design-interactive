/**
 * An auction with automatic bidding: each bidder tells the site the most they would pay, and the site
 * bids for them, only as much as it takes to lead. The price is therefore one step above the second
 * highest maximum, never the winner's own. Bids must be taken one after another: which of two equal
 * maximums came first decides who leads.
 */
export interface Bid {
  bidder: string;
  /** The most they would pay, in dollars. */
  max: number;
}

export interface AuctionState {
  price: number;
  leader: string | undefined;
  /** The leader's maximum, which the site keeps secret. */
  leaderMax: number;
  /** The highest maximum among the others, once someone else has bid. */
  rivalMax: number | undefined;
}

/** One step above the highest rival, but never more than the leader would pay. */
const priceOf = (leaderMax: number, rivalMax: number | undefined) =>
  rivalMax === undefined ? START_PRICE : Math.min(leaderMax, rivalMax + STEP);

export const START_PRICE = 10;
export const STEP = 1;

export const OPENING: AuctionState = {
  price: START_PRICE,
  leader: undefined,
  leaderMax: 0,
  rivalMax: undefined,
};

/** The bid's effect, or `undefined` when it is too low to be accepted. */
export function placeBid(state: AuctionState, bid: Bid): AuctionState | undefined {
  if (state.leader === undefined)
    return bid.max >= state.price
      ? { price: state.price, leader: bid.bidder, leaderMax: bid.max, rivalMax: undefined }
      : undefined;
  // The leader raising their own maximum only shows if they led by less than a full step.
  if (bid.bidder === state.leader)
    return bid.max > state.leaderMax
      ? { ...state, leaderMax: bid.max, price: priceOf(bid.max, state.rivalMax) }
      : undefined;
  if (bid.max < state.price + STEP) return undefined;
  if (bid.max > state.leaderMax)
    return {
      price: priceOf(bid.max, state.leaderMax),
      leader: bid.bidder,
      leaderMax: bid.max,
      rivalMax: state.leaderMax,
    };
  // Accepted bids rise above the price, so this one is at least the rivals' highest so far.
  return { ...state, rivalMax: bid.max, price: priceOf(state.leaderMax, bid.max) };
}

export interface PlayedBid extends Bid {
  /** The state after the bid; the same as before when it was refused. */
  after: AuctionState;
  accepted: boolean;
}

export function playBids(bids: readonly Bid[]): PlayedBid[] {
  let state = OPENING;
  return bids.map((bid) => {
    const next = placeBid(state, bid);
    if (next) state = next;
    return { ...bid, after: state, accepted: next !== undefined };
  });
}
