import { useState } from "react";
import { ANSWERS, runBatches } from "./batching";
import { Stepper } from "./Stepper";

const WIDTH = 300;
const ROW = 18;

/** Answers written on one GPU, one row per place in the batch, with fixed or continuous batching. */
export function BatchingWidget() {
  const [places, setPlaces] = useState(4);
  const [continuous, setContinuous] = useState(false);
  const run = runBatches(places, continuous);
  // The same scale for both ways, so switching shows the difference.
  const scale = WIDTH / runBatches(places, false).seconds;
  return (
    <div className="widget">
      <Stepper label="Answers at once" value={places} min={1} max={6} onChange={setPlaces} />
      <label className="widget-check">
        <input
          type="checkbox"
          checked={continuous}
          onChange={(event) => setContinuous(event.target.checked)}
        />
        <span>Continuous batching: a waiting request takes a place as soon as one is free</span>
      </label>
      <svg
        viewBox={`0 0 ${WIDTH} ${places * ROW}`}
        className="ordering-lanes"
        role="img"
        aria-label={`Answers over time in ${places} ${places === 1 ? "place" : "places"}, done after ${run.seconds} seconds`}
      >
        {run.answers.map((answer) => (
          <g key={answer.request}>
            <rect
              x={answer.from * scale + 0.5}
              y={answer.place * ROW + 2}
              width={(answer.to - answer.from) * scale - 1}
              height={ROW - 4}
              rx={2}
              className="batch-answer"
            />
            <text
              x={((answer.from + answer.to) / 2) * scale}
              y={answer.place * ROW + ROW / 2 + 3}
              textAnchor="middle"
              className="batch-label"
            >
              {answer.request}
            </text>
          </g>
        ))}
      </svg>
      <div className="figure-table">
        <table>
          <tbody>
            <tr>
              <th scope="row">All answers done after</th>
              <td className="mono">{run.seconds} s</td>
            </tr>
            <tr>
              <th scope="row">Average wait for a full answer</th>
              <td className="mono">{run.averageSeconds.toFixed(1)} s</td>
            </tr>
            <tr>
              <th scope="row">Places in use</th>
              <td className="mono">{Math.round(run.used * 100)}%</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="hint">
        {ANSWERS.length} requests waiting at the start, with answers of 2 to 9 seconds. Each row is one place
        on the GPU; gaps are places with nothing to write.
      </p>
    </div>
  );
}
