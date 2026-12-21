import { useState, useSyncExternalStore } from "react";
import { Icon } from "../ui/Icon";
import type { MetricsHistory } from "./metrics-history";
import { TimeChart } from "./TimeChart";
import type { RecentTraces } from "./traces";
import { RequestWaterfall } from "./Waterfall";

const ms = (value: number) => `${value < 10 ? value.toFixed(1) : value.toFixed(0)} ms`;
const perSecond = (value: number) => `${value < 10 ? value.toFixed(1) : value.toFixed(0)}/s`;
const percent = (value: number) => `${(value * 100).toFixed(0)}%`;

const CHARTS = ["Latency", "Throughput & errors", "Utilization", "Requests"] as const;
type ChartName = (typeof CHARTS)[number];

/**
 * The run over time, in a drawer under the metric tiles: one chart at a time, picked by tab. Closed,
 * only the tab bar shows, so the canvas keeps the space. Each point is the average over the last few
 * seconds of simulated time. The last tab follows single requests through the design.
 */
export function ChartsDrawer({ history, traces }: { history: MetricsHistory; traces: RecentTraces }) {
  const [open, setOpen] = useState(false);
  const [chart, setChart] = useState<ChartName>("Latency");
  const changed = useSyncExternalStore(history.subscribe, () => history.current().changes.length > 0);

  return (
    <section aria-label="Charts">
      <div className="drawer-bar">
        <button
          type="button"
          className="drawer-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          title={open ? "Hide the charts" : "Show the charts"}
        >
          <Icon name={open ? "chevd" : "chevu"} small />
          Charts
        </button>
        <div role="tablist" aria-label="Chart" style={{ display: "flex", gap: "var(--space-3)" }}>
          {CHARTS.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={chart === name}
              onClick={() => {
                setChart(name);
                setOpen(true);
              }}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      {open && (
        <div className="drawer-body" role="tabpanel" aria-label={chart}>
          {chart === "Latency" && (
            <TimeChart
              key={chart}
              title="Latency: half of requests finish within p50, all but the slowest 1% within p99"
              history={history}
              formatValue={ms}
              series={(c) => [
                { label: "p50", values: c.p50Ms },
                { label: "p99", values: c.p99Ms },
              ]}
            />
          )}
          {chart === "Throughput & errors" && (
            <TimeChart
              key={chart}
              title="Requests per second, completed and rejected"
              history={history}
              formatValue={perSecond}
              series={(c) => [
                { label: "completed", values: c.completedPerSecond },
                { label: "rejected", values: c.rejectedPerSecond },
              ]}
            />
          )}
          {chart === "Utilization" && (
            <TimeChart
              key={chart}
              title="Share of busy cores per server, database and cache"
              history={history}
              formatValue={percent}
              maxY={1}
              series={(c) => c.utilization.map((s) => ({ label: s.id, values: s.values }))}
            />
          )}
          {chart === "Requests" && <RequestWaterfall traces={traces} />}
          {chart !== "Requests" && changed && (
            <p className="muted" style={{ margin: "var(--space-2) 0 0", fontSize: 12 }}>
              Dashed line: a component or connection changed there, so the run started again from that point
              with empty queues and caches. Settings changes apply without starting again.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
