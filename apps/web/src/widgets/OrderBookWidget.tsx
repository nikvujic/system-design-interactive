import { useState } from "react";
import { BOOK, match, type Order, type Side } from "./order-book";

const PRICES = [99, 100, 101, 102, 104];
const QUANTITIES = [10, 40, 70, 120];

/** The book as two lists, asks above bids, best prices nearest the middle. */
function BookTable({ book }: { book: readonly Order[] }) {
  const asks = book.filter((o) => o.side === "sell").sort((x, y) => y.price - x.price || y.time - x.time);
  const bids = book.filter((o) => o.side === "buy").sort((x, y) => y.price - x.price || x.time - y.time);
  const row = (o: Order) => (
    <tr key={o.id}>
      <th scope="row">{o.id}</th>
      <td className={o.side === "sell" ? "mono bad" : "mono"}>{o.side === "sell" ? "sell" : "buy"}</td>
      <td className="mono">{o.price}</td>
      <td className="mono">{o.quantity}</td>
    </tr>
  );
  return (
    <div className="figure-table">
      <table>
        <tbody>
          {asks.map(row)}
          {bids.map(row)}
        </tbody>
      </table>
    </div>
  );
}

/** One stock's order book and an incoming order matched against it by price-time priority. */
export function OrderBookWidget() {
  const [side, setSide] = useState<Side>("buy");
  const [price, setPrice] = useState(101);
  const [quantity, setQuantity] = useState(40);
  const incoming: Order = { id: "New", side, price, quantity, time: 10 };
  const result = match(BOOK, incoming);
  const choice = <T extends string | number>(label: string, values: T[], value: T, set: (v: T) => void) => (
    <div className="geo-places">
      <span className="caption">{label}</span>
      {values.map((v) => (
        <button key={v} type="button" className="btn" aria-pressed={value === v} onClick={() => set(v)}>
          {v}
        </button>
      ))}
    </div>
  );
  const filled = result.trades.reduce((sum, t) => sum + t.quantity, 0);
  return (
    <div className="widget">
      {choice<Side>("New order", ["buy", "sell"], side, setSide)}
      {choice("Limit price", PRICES, price, setPrice)}
      {choice("Shares", QUANTITIES, quantity, setQuantity)}
      <p className="hint">
        Trades:{" "}
        {result.trades.length === 0
          ? "none"
          : result.trades
              .map((t) => `${t.quantity} at ${t.price} with ${side === "buy" ? t.seller : t.buyer}`)
              .join(", ")}
      </p>
      <span className="caption">The book afterwards</span>
      <BookTable book={result.book} />
      <p className={`widget-verdict ${filled === quantity ? "ok" : "bad"}`} role="status">
        {filled === quantity
          ? `Filled all ${quantity} shares.`
          : filled === 0
            ? `Nothing matched; the order rests in the book at ${price}.`
            : `Filled ${filled} of ${quantity}; the other ${quantity - filled} rest in the book at ${price}.`}
      </p>
    </div>
  );
}
