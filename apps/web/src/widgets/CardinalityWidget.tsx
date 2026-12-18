import { useState } from "react";
import { bytes, cardinality, LABELS, TOO_MANY_SERIES } from "./cardinality";

/** One latency metric with a choice of labels: how many time series it becomes, and its storage. */
export function CardinalityWidget() {
  const [labels, setLabels] = useState<string[]>(["endpoint", "status", "region"]);
  const result = cardinality(labels);
  const toggle = (id: string) =>
    setLabels((current) => (current.includes(id) ? current.filter((l) => l !== id) : [...current, id]));
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">Labels on the request latency metric</legend>
        {LABELS.map((label) => (
          <label key={label.id} className="widget-check">
            <input type="checkbox" checked={labels.includes(label.id)} onChange={() => toggle(label.id)} />
            <span>
              {label.name} <span className="faint">({label.values.toLocaleString("en-US")} values)</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="figure-table">
        <table>
          <tbody>
            <tr>
              <th scope="row">Time series</th>
              <td className="mono">{result.series.toLocaleString("en-US")}</td>
            </tr>
            <tr>
              <th scope="row">Storage per day (a sample every 10 s)</th>
              <td className="mono">{bytes(result.bytesPerDay)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className={`widget-verdict ${result.tooMany ? "bad" : "ok"}`} role="status">
        {result.tooMany
          ? `Over ${TOO_MANY_SERIES.toLocaleString("en-US")} series for one metric: the store's index no longer fits in memory, and queries crawl.`
          : "A manageable number of series."}
      </p>
    </div>
  );
}
