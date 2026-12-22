import { useState } from "react";
import { customerRows, ORDERS, type Question, type Storage, salesByCountry } from "./customer-history";

const STORAGES: { id: Storage; label: string }[] = [
  { id: "overwrite", label: "Overwrite the row" },
  { id: "versions", label: "Add a row" },
];
const QUESTIONS: { id: Question; label: string }[] = [
  { id: "atSale", label: "At the time of sale" },
  { id: "now", label: "Where they live now" },
];

/** What a sales report says after a customer moved, by how the move was stored in the customer table. */
export function CustomerHistoryWidget() {
  const [storage, setStorage] = useState<Storage>("overwrite");
  const [question, setQuestion] = useState<Question>("atSale");
  const { totals, right } = salesByCountry(storage, question);
  return (
    <div className="widget">
      <div className="geo-places">
        <span className="caption">When Ana moves on 1 March</span>
        {STORAGES.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className="btn"
            aria-pressed={storage === id}
            onClick={() => setStorage(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="geo-places">
        <span className="caption">Sales per country</span>
        {QUESTIONS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className="btn"
            aria-pressed={question === id}
            onClick={() => setQuestion(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="figure-table">
        <table>
          <caption className="caption">Customers</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Country</th>
              <th scope="col">Valid</th>
            </tr>
          </thead>
          <tbody>
            {customerRows(storage).map((row) => (
              <tr key={row.key}>
                <td>{row.name}</td>
                <td>{row.country}</td>
                <td>{row.until ? `until ${row.until}` : "now"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="figure-table">
        <table>
          <caption className="caption">Report, January to March</caption>
          <tbody>
            {Object.entries(totals).map(([country, total]) => (
              <tr key={country}>
                <th scope="row">{country}</th>
                <td className="mono">${total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={`widget-verdict ${right ? "ok" : "bad"}`} role="status">
        {right
          ? "The report answers the question."
          : "Ana's January and February orders have moved to Germany, although she lived in Serbia then."}
      </p>
      <p className="hint">
        Orders: {ORDERS.map(({ month, name, amount }) => `${name} $${amount} in ${month}`).join(", ")}.
      </p>
    </div>
  );
}
