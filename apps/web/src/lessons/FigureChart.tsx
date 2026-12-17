import type { Figure } from "@sdi/schema";
import { useState } from "react";

const WIDTH = 280;
const HEIGHT = 170;
const PAD = { left: 30, right: 16, top: 18, bottom: 34 };

/** The smallest axis top of five round steps (1, 2 or 5 times a power of ten) that fits `value`. */
function axisMax(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value / 5));
  const step = [1, 2, 5, 10].map((m) => m * power).find((candidate) => candidate * 5 >= value) ?? 10 * power;
  return step * 5;
}

/**
 * A step's chart: one series of points joined by a line. Pointing at a point shows its
 * values above the chart, and the numbers are also available as a table.
 */
export function FigureChart({ figure }: { figure: Figure }) {
  const [active, setActive] = useState<number>();
  const xMax = axisMax(Math.max(...figure.points.map((p) => p.x)));
  const yMax = axisMax(Math.max(...figure.points.map((p) => p.y)));
  const sx = (x: number) => PAD.left + (x / xMax) * (WIDTH - PAD.left - PAD.right);
  const sy = (y: number) => HEIGHT - PAD.bottom - (y / yMax) * (HEIGHT - PAD.top - PAD.bottom);
  const ticks = (max: number) => [0, 1, 2, 3, 4, 5].map((i) => (i * max) / 5);
  const format = (value: number, unit: string) => `${value}${unit === "%" ? "%" : ` ${unit}`}`;
  const shown = active === undefined ? undefined : figure.points[active];

  return (
    <figure className="figure">
      <figcaption className="figure-head">
        <span className="caption">{figure.title}</span>
        <span className="figure-readout" aria-hidden="true">
          {shown
            ? `${figure.x.label} ${format(shown.x, figure.x.unit)} · ${figure.y.label} ${format(shown.y, figure.y.unit)}`
            : "Point at a dot for its numbers"}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="figure-plot"
        role="img"
        aria-label={`${figure.title}. ${figure.y.label} against ${figure.x.label}; the numbers are in the table below.`}
      >
        {ticks(yMax).map((y) => (
          <g key={`y${y}`}>
            <line x1={PAD.left} x2={WIDTH - PAD.right} y1={sy(y)} y2={sy(y)} className="figure-grid" />
            <text x={PAD.left - 4} y={sy(y) + 3} textAnchor="end" className="figure-tick">
              {y}
            </text>
          </g>
        ))}
        {ticks(xMax).map((x) => (
          <text
            key={`x${x}`}
            x={sx(x)}
            y={HEIGHT - PAD.bottom + 12}
            textAnchor="middle"
            className="figure-tick"
          >
            {x}
          </text>
        ))}
        <text x={PAD.left - 4} y={PAD.top - 8} className="figure-axis">
          {figure.y.label} ({figure.y.unit})
        </text>
        <text x={WIDTH - PAD.right} y={HEIGHT - 4} textAnchor="end" className="figure-axis">
          {figure.x.label} ({figure.x.unit})
        </text>
        <polyline
          className="figure-line"
          points={figure.points.map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ")}
        />
        {figure.points.map((p, i) => (
          <circle
            key={`${p.x},${p.y}`}
            cx={sx(p.x)}
            cy={sy(p.y)}
            r={4}
            className={i === active ? "figure-dot active" : "figure-dot"}
          />
        ))}
        {/* Hit areas larger than the dots, so each point is easy to reach with a pointer. */}
        {figure.points.map((p, i) => (
          <circle
            key={`hit${p.x},${p.y}`}
            cx={sx(p.x)}
            cy={sy(p.y)}
            r={10}
            className="figure-hit"
            onPointerEnter={() => setActive(i)}
            onPointerLeave={() => setActive(undefined)}
          />
        ))}
      </svg>
      <p className="hint figure-caption">{figure.caption}</p>
      <details className="figure-table">
        <summary className="caption">Show the numbers</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">
                {figure.x.label} ({figure.x.unit})
              </th>
              <th scope="col">
                {figure.y.label} ({figure.y.unit})
              </th>
            </tr>
          </thead>
          <tbody>
            {figure.points.map((p) => (
              <tr key={`${p.x},${p.y}`}>
                <td>{p.x}</td>
                <td>{p.y}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
