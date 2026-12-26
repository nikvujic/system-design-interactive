import { useState } from "react";
import { CDN_HIT_RATE, monthlyBill, REQUEST_MS } from "./monthly-bill";

const RATES = [10, 100, 1000, 10_000, 100_000];
const SIZES = [
  { kb: 2, label: "2 KB, data" },
  { kb: 20, label: "20 KB, a page" },
  { kb: 200, label: "200 KB, a photo" },
];

const dollars = (value: number) => `$${Math.round(value).toLocaleString("en-US")}`;

/** What a shop pays a month, line by line, for the traffic and size of answers the reader picks. */
export function MonthlyBillWidget() {
  const [rate, setRate] = useState(1000);
  const [kb, setKb] = useState(20);
  const [cdn, setCdn] = useState(false);
  const bill = monthlyBill(rate, kb, cdn);
  const largest = Math.max(...bill.lines.map((line) => line.monthly));
  return (
    <div className="widget">
      <div className="geo-places">
        <span className="caption">Requests a second</span>
        {RATES.map((value) => (
          <button
            key={value}
            type="button"
            className="btn"
            aria-pressed={rate === value}
            onClick={() => setRate(value)}
          >
            {value.toLocaleString("en-US")}
          </button>
        ))}
      </div>
      <div className="geo-places">
        <span className="caption">Average answer</span>
        {SIZES.map((size) => (
          <button
            key={size.kb}
            type="button"
            className="btn"
            aria-pressed={kb === size.kb}
            onClick={() => setKb(size.kb)}
          >
            {size.label}
          </button>
        ))}
      </div>
      <label className="widget-check">
        <input type="checkbox" checked={cdn} onChange={(event) => setCdn(event.target.checked)} />
        <span>Put a CDN in front, which answers {CDN_HIT_RATE * 100}% of the requests</span>
      </label>
      <div className="figure-table">
        <table>
          <thead>
            <tr>
              <th scope="col">Each month</th>
              <th scope="col">Price</th>
              <th scope="col">Share</th>
            </tr>
          </thead>
          <tbody>
            {bill.lines.map((line) => (
              <tr key={line.label}>
                <th scope="row">{line.label}</th>
                <td className={line.monthly === largest ? "mono bad" : "mono"}>{dollars(line.monthly)}</td>
                <td className="mono">{Math.round((line.monthly / bill.total) * 100)}%</td>
              </tr>
            ))}
            <tr>
              <th scope="row">Total</th>
              <td className="mono">{dollars(bill.total)}</td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <p className="widget-verdict" role="status">
        A million requests cost ${bill.perMillionRequests.toFixed(2)}.
      </p>
      <p className="hint">
        For traffic that goes on day and night. A request takes {REQUEST_MS} ms of a core, machines are kept
        below 60% busy, and data costs 9 cents per GB at first and less in bulk. Initial estimates.
      </p>
    </div>
  );
}
