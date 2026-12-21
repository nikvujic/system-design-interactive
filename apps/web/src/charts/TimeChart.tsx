import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { Column, HistoryColumns, MetricsHistory } from "./metrics-history";

/** How many lines a chart can draw: the theme has a color for each (`--series-1` to `--series-8`). */
export const SERIES_COUNT = 8;

/** The theme's line colors, in order; the chart draws on a canvas, so it needs the values. */
function seriesColors(): string[] {
  const style = getComputedStyle(document.documentElement);
  return Array.from({ length: SERIES_COUNT }, (_, i) => style.getPropertyValue(`--series-${i + 1}`).trim());
}

export interface ChartSeries {
  label: string;
  values: Column;
}

/** Height of the plot with its axes, in pixels. The legend goes below it. */
const PLOT_HEIGHT = 140;

/** Axis and grid colors from the theme's tokens; the chart draws on a canvas, so it needs the values. */
function axisStyle() {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return {
    stroke: token("--text-muted"),
    grid: { stroke: token("--line"), width: 1 },
    ticks: { show: false },
    font: `11px ${token("--font-mono")}`,
  };
}

/**
 * A line chart of the run's history, with simulated time along the bottom. It subscribes to the
 * history and redraws itself when a sample arrives, without re-rendering React. The chart is
 * rebuilt only when its set of lines changes (for example a server is added).
 */
export function TimeChart({
  title,
  history,
  series,
  formatValue,
  maxY,
}: {
  title: string;
  history: MetricsHistory;
  /** Picks the lines to draw from the history; at most `SERIES_COUNT`. */
  series: (columns: HistoryColumns) => ChartSeries[];
  /** Text for a value, used on the y-axis and in the legend. */
  formatValue: (value: number) => string;
  /** A fixed top for the y-axis (such as 100% utilization); otherwise it fits the data. */
  maxY?: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  // The options are read when a chart is built; keeping them in a ref lets the effect below run
  // once, even though the functions passed in are new on every render.
  const options = useRef({ series, formatValue, maxY });
  options.current = { series, formatValue, maxY };

  useEffect(() => {
    const target = container.current!;
    let chart: uPlot | undefined;
    let labels = "";

    const build = (lines: ChartSeries[]) => {
      chart?.destroy();
      const { formatValue: format, maxY: top } = options.current;
      const axis = axisStyle();
      const colors = seriesColors();
      const opts: uPlot.Options = {
        width: target.clientWidth,
        height: PLOT_HEIGHT,
        scales: {
          x: { time: false },
          y: { range: (_u, _min, max) => [0, top ?? (max > 0 ? max * 1.1 : 1)] },
        },
        axes: [
          { ...axis, values: (_u, ticks) => ticks.map((t) => `${t} s`) },
          { ...axis, size: 60, values: (_u, ticks) => ticks.map(format) },
        ],
        series: [
          { label: "time", value: (_u, v) => (v == null ? "-" : `${v.toFixed(1)} s`) },
          ...lines.map((line, i) => ({
            label: line.label,
            stroke: colors[i],
            width: 2,
            points: { show: false },
            // Under the pointer, the value at that moment; otherwise the latest one.
            value: (u: uPlot, v: number | null, seriesIndex: number) => {
              const shown = u.cursor.idx == null ? latest(u.data[seriesIndex]) : v;
              return shown == null ? "-" : format(shown);
            },
          })),
        ],
        cursor: { y: false, points: { size: 8 } },
        hooks: { draw: [(u) => drawChanges(u, history.current().changes, axis.stroke)] },
      };
      chart = new uPlot(opts, data(history.current(), lines), target);
    };

    const update = () => {
      const columns = history.current();
      const lines = options.current.series(columns).slice(0, SERIES_COUNT);
      const next = lines.map((line) => line.label).join("\n");
      if (!chart || next !== labels) {
        labels = next;
        build(lines);
      } else {
        chart.setData(data(columns, lines));
        // Without the pointer over the chart, the legend shows the latest values, so refresh it.
        if (chart.cursor.idx == null) chart.setLegend({ idx: null as unknown as number });
      }
    };

    update();
    const unsubscribe = history.subscribe(update);
    // Follow the width only: the height includes the legend, so following it would keep growing.
    let width = target.clientWidth;
    const resize = new ResizeObserver(() => {
      if (target.clientWidth === width) return;
      width = target.clientWidth;
      chart?.setSize({ width, height: PLOT_HEIGHT });
    });
    resize.observe(target);
    return () => {
      unsubscribe();
      resize.disconnect();
      chart?.destroy();
    };
  }, [history]);

  return (
    <figure className="time-chart" style={{ margin: 0, minWidth: 0 }}>
      <figcaption className="caption">{title}</figcaption>
      <div ref={container} />
    </figure>
  );
}

/** The last value of a series that is not missing. */
function latest(values: ArrayLike<number | null | undefined> | undefined): number | null {
  if (!values) return null;
  for (let i = values.length - 1; i >= 0; i--) {
    const value = values[i];
    if (value != null) return value;
  }
  return null;
}

function data(columns: HistoryColumns, lines: ChartSeries[]): uPlot.AlignedData {
  return [columns.time, ...lines.map((line) => line.values)];
}

/** A dashed line at each time a change to the design started a new run. */
function drawChanges(u: uPlot, changes: number[], color: string) {
  if (changes.length === 0) return;
  const { ctx } = u;
  const { top, height } = u.bbox;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = devicePixelRatio;
  ctx.setLineDash([4 * devicePixelRatio, 4 * devicePixelRatio]);
  for (const change of changes) {
    const x = Math.round(u.valToPos(change, "x", true));
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, top + height);
    ctx.stroke();
  }
  ctx.restore();
}
