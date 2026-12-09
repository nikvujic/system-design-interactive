import type { MetricsHistory } from "./metrics-history";
import { TimeChart } from "./TimeChart";

const ms = (value: number) => `${value < 10 ? value.toFixed(1) : value.toFixed(0)} ms`;
const perSecond = (value: number) => `${value < 10 ? value.toFixed(1) : value.toFixed(0)}/s`;
const percent = (value: number) => `${(value * 100).toFixed(0)}%`;

/**
 * The run over time: latency, throughput against rejected requests, and how busy each
 * server, database and cache is.
 * Each point is the average over the last few seconds of simulated time.
 */
export function Charts({ history }: { history: MetricsHistory }) {
  return (
    <section
      aria-label="Charts"
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
        gap: 16,
        padding: "8px 16px",
        borderTop: "1px solid #e5e7eb",
      }}
    >
      <TimeChart
        title="Latency"
        history={history}
        formatValue={ms}
        series={(c) => [
          { label: "p50", values: c.p50Ms },
          { label: "p99", values: c.p99Ms },
        ]}
      />
      <TimeChart
        title="Requests"
        history={history}
        formatValue={perSecond}
        series={(c) => [
          { label: "completed", values: c.completedPerSecond },
          { label: "rejected", values: c.rejectedPerSecond },
        ]}
      />
      <TimeChart
        title="Utilization"
        history={history}
        formatValue={percent}
        maxY={1}
        series={(c) => c.utilization.map((s) => ({ label: s.id, values: s.values }))}
      />
    </section>
  );
}
