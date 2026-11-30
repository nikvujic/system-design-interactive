import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { Column, HistoryColumns, MetricsHistory } from "./metrics-history";

/**
 * Line colors, used in this order and never cycled: series 1 is always blue, series 2 orange.
 * Checked for color-blind separation. Several are light on white, so every line is also named, with
 * its current value, in the legend.
 */
export const SERIES_COLORS = [
  "#257de0",
  "#f47230",
  "#00b894",
  "#f2a600",
  "#ee7fac",
  "#008a17",
  "#6a4ce2",
  "#ec4647",
] as const;

export interface ChartSeries {
  label: string;
  values: Column;
}

/** Height of the plot with its axes, in pixels. The legend goes below it. */
const PLOT_HEIGHT = 140;

const AXIS = { stroke: "#6b7280", grid: { stroke: "#f0f1f3", width: 1 }, ticks: { show: false } };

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
  /** Picks the lines to draw from the history; at most `SERIES_COLORS.length`. */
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
      const opts: uPlot.Options = {
        width: target.clientWidth,
        height: PLOT_HEIGHT,
        scales: {
          x: { time: false },
          y: { range: (_u, _min, max) => [0, top ?? (max > 0 ? max * 1.1 : 1)] },
        },
        axes: [
          { ...AXIS, values: (_u, ticks) => ticks.map((t) => `${t} s`) },
          { ...AXIS, size: 56, values: (_u, ticks) => ticks.map(format) },
        ],
        series: [
          { label: "time", value: (_u, v) => (v == null ? "-" : `${v.toFixed(1)} s`) },
          ...lines.map((line, i) => ({
            label: line.label,
            stroke: SERIES_COLORS[i],
            width: 2,
            points: { show: false },
            value: (_u: uPlot, v: number | null) => (v == null ? "-" : format(v)),
          })),
        ],
        cursor: { y: false, points: { size: 8 } },
      };
      chart = new uPlot(opts, data(history.current(), lines), target);
    };

    const update = () => {
      const columns = history.current();
      const lines = options.current.series(columns).slice(0, SERIES_COLORS.length);
      const next = lines.map((line) => line.label).join("\n");
      if (!chart || next !== labels) {
        labels = next;
        build(lines);
      } else {
        chart.setData(data(columns, lines));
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
    <figure style={{ margin: 0, minWidth: 0 }}>
      <figcaption style={{ fontSize: 12, fontWeight: 600, color: "#374151" }}>{title}</figcaption>
      <div ref={container} />
    </figure>
  );
}

function data(columns: HistoryColumns, lines: ChartSeries[]): uPlot.AlignedData {
  return [columns.time, ...lines.map((line) => line.values)];
}
