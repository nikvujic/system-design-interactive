import { useState } from "react";
import { bookDuringPartition, type PartitionChoice, REPLICAS } from "./partition";
import { Stepper } from "./Stepper";

const WIDTH = 260;
const HEIGHT = 96;
const REPLICA_NAMES = Array.from({ length: REPLICAS }, (_, i) => `replica ${i + 1}`);

/**
 * Five replicas split by a partition, with a customer on each side booking the last seat: which
 * sides accept under each choice, and what the system holds when the network heals.
 */
export function PartitionWidget() {
  const [choice, setChoice] = useState<PartitionChoice>("consistent");
  const [left, setLeft] = useState(3);
  const result = bookDuringPartition(choice, left);
  const split = WIDTH * (left / REPLICAS);
  const replica = (i: number) => {
    const onLeft = i < left;
    const count = onLeft ? left : REPLICAS - left;
    const index = onLeft ? i : i - left;
    const start = onLeft ? 0 : split;
    const width = onLeft ? split : WIDTH - split;
    return { x: start + (width / (count + 1)) * (index + 1), y: 40 };
  };
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">During the partition</legend>
        <label className="widget-check">
          <input
            type="radio"
            name="partition"
            checked={choice === "consistent"}
            onChange={() => setChoice("consistent")}
          />
          <span>Stay consistent: only a side with a majority accepts writes</span>
        </label>
        <label className="widget-check">
          <input
            type="radio"
            name="partition"
            checked={choice === "available"}
            onChange={() => setChoice("available")}
          />
          <span>Stay available: every side accepts writes</span>
        </label>
      </fieldset>
      <Stepper label="Replicas on the left" value={left} min={1} max={REPLICAS - 1} onChange={setLeft} />
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="partition-map"
        role="img"
        aria-label="Replicas on each side of the partition"
      >
        <line x1={split} x2={split} y1={4} y2={HEIGHT - 4} className="partition-split" />
        {REPLICA_NAMES.map((name, i) => {
          const { x, y } = replica(i);
          return <circle key={name} cx={x} cy={y} r={9} className="partition-replica" />;
        })}
        {(["left", "right"] as const).map((side) => {
          const accepted = result[side];
          const x = side === "left" ? split / 2 : split + (WIDTH - split) / 2;
          return (
            <text
              key={side}
              x={x}
              y={80}
              textAnchor="middle"
              className={accepted ? "partition-ok" : "partition-refused"}
            >
              {accepted ? "booked" : "refused"}
            </text>
          );
        })}
      </svg>
      <p className="hint">
        Circles: replicas. The dashed line is the partition; a customer on each side books the last seat.
      </p>
      <p className={`widget-verdict ${result.bookings > 1 ? "bad" : "ok"}`} role="status">
        {result.bookings > 1
          ? "When the network heals, the last seat has been sold twice: the system must pick one customer and apologize to the other."
          : `When the network heals, there is one booking. The customer on the ${result.left ? "right" : "left"} got an error and can try again.`}
      </p>
    </div>
  );
}
