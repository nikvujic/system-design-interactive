import { useState } from "react";
import { allDoneAt, handle, outOfOrder, PARTITIONS, type Spread, STEP_NAME } from "./ordering";

const SPREADS: { id: Spread; label: string }[] = [
  { id: "roundRobin", label: "Round robin: each event to the next partition" },
  { id: "byOrder", label: "By order id: every event of an order to the same partition" },
  { id: "onePartition", label: "One partition for everything" },
];
const WIDTH = 300;
const ROW = 26;
const LABEL = 30;
const END = 16;
const LANES = Array.from({ length: PARTITIONS }, (_, p) => `P${p + 1}`);

/**
 * Nine events about three orders written to a log of three partitions, each with its own consumer:
 * when each event is handled, which ones of an order are handled before an earlier one finished,
 * and how long the whole batch takes.
 */
export function OrderingWidget() {
  const [spread, setSpread] = useState<Spread>("roundRobin");
  const handled = handle(spread);
  const late = outOfOrder(handled);
  const isLate = (order: string, step: number) => late.some((l) => l.order === order && l.step === step);
  const x = (time: number) => LABEL + (time / END) * (WIDTH - LABEL - 2);
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">How events are spread over the partitions</legend>
        {SPREADS.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="ordering-spread"
              checked={spread === option.id}
              onChange={() => setSpread(option.id)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <svg
        viewBox={`0 0 ${WIDTH} ${ROW * PARTITIONS + 14}`}
        className="ordering-lanes"
        role="img"
        aria-label="When each partition's consumer handles each event"
      >
        {LANES.map((lane, p) => (
          <g key={lane}>
            <text x={0} y={p * ROW + 16} className="figure-tick">
              {lane}
            </text>
            <line
              x1={LABEL}
              x2={WIDTH - 2}
              y1={p * ROW + 12}
              y2={p * ROW + 12}
              className="replication-track"
            />
          </g>
        ))}
        {handled.map((event) => (
          <g key={`${event.order}${event.step}`}>
            <rect
              x={x(event.start) + 0.5}
              y={event.partition * ROW + 3}
              width={x(event.finish) - x(event.start) - 1}
              height={ROW - 8}
              rx={3}
              className={isLate(event.order, event.step) ? "ordering-event late" : "ordering-event"}
            />
            <text
              x={(x(event.start) + x(event.finish)) / 2}
              y={event.partition * ROW + 16}
              textAnchor="middle"
              className="ordering-label"
            >
              {event.order}
              {event.step}
            </text>
          </g>
        ))}
        {[0, 5, 10, 15].map((time) => (
          <text key={time} x={x(time)} y={ROW * PARTITIONS + 11} textAnchor="middle" className="figure-tick">
            {time}
          </text>
        ))}
      </svg>
      <p className="hint">
        A1 is order A placed, A2 paid, A3 shipped. Events are written one per time unit; a box spans the time
        its partition's consumer spends on it.
      </p>
      <p className="widget-verdict ok">All nine events are handled by time {allDoneAt(handled)}.</p>
      <p className={`widget-verdict ${late.length > 0 ? "bad" : "ok"}`} role="status">
        {late.length === 0
          ? "Every order's events are handled in the order they happened."
          : late
              .map(
                (l) =>
                  `Order ${l.order}: “${STEP_NAME[l.step as 1 | 2 | 3]}” is handled before “${STEP_NAME[l.before as 1 | 2 | 3]}” is done.`,
              )
              .join(" ")}
      </p>
    </div>
  );
}
