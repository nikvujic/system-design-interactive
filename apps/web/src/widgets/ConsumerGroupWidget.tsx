import { useState } from "react";
import { assign, CONSUMER_CAPACITY, MESSAGES_PER_SECOND, summarize } from "./consumer-groups";
import { Stepper } from "./Stepper";

/** A topic's partitions spread over a group of consumers, with each consumer's load against its capacity. */
export function ConsumerGroupWidget() {
  const [partitions, setPartitions] = useState(3);
  const [consumers, setConsumers] = useState(6);
  const group = assign(partitions, consumers);
  const summary = summarize(group);
  return (
    <div className="widget">
      <Stepper label="Partitions" value={partitions} min={1} max={12} onChange={setPartitions} />
      <Stepper label="Consumers in the group" value={consumers} min={1} max={12} onChange={setConsumers} />
      <div className="figure-table">
        <table>
          <tbody>
            {group.map((consumer) => (
              <tr key={consumer.name}>
                <th scope="row">{consumer.name}</th>
                <td className="mono">
                  {consumer.partitions.length === 0
                    ? "idle"
                    : `partition${consumer.partitions.length === 1 ? "" : "s"} ${consumer.partitions.map((p) => p + 1).join(", ")}`}
                </td>
                <td className={consumer.behind ? "mono bad" : "mono"}>
                  {Math.round(consumer.load).toLocaleString("en-US")}/s
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={`widget-verdict ${summary.behind > 0 ? "bad" : "ok"}`} role="status">
        {summary.behind > 0
          ? `${summary.behind} consumer${summary.behind === 1 ? " gets" : "s get"} more than ${CONSUMER_CAPACITY.toLocaleString("en-US")} messages a second and fall${summary.behind === 1 ? "s" : ""} further behind`
          : "Every consumer keeps up"}
        {summary.idle > 0
          ? `; ${summary.idle} ${summary.idle === 1 ? "has" : "have"} no partition to read.`
          : "."}
      </p>
      <p className="hint">
        {MESSAGES_PER_SECOND.toLocaleString("en-US")} messages a second, spread evenly over the partitions.
      </p>
    </div>
  );
}
