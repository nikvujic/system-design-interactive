import { designCost, formatMonthly } from "@sdi/engine";
import { DesignCanvas, type DesignEditing } from "./canvas/DesignCanvas";
import { Charts } from "./charts/Charts";
import { RunControls } from "./controls/RunControls";
import { useDesignStore } from "./design/design-store";
import { FileActions } from "./design/FileActions";
import { HistoryButtons, useHistoryShortcuts } from "./design/History";
import { Inspector } from "./design/Inspector";
import { Palette, Problems } from "./design/Palette";
import { useCheckedDesign } from "./design/simulation-design";
import { useSimulation } from "./simulation/use-simulation";

const ms = (value: number) => `${value.toFixed(1)} ms`;
const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

/**
 * Canvas edits go straight to the design store. Defined once, outside the component, so the canvas
 * always receives the same object and does not re-render because of it.
 */
const editing: DesignEditing = {
  moveNode: (id, position) => useDesignStore.getState().moveNode(id, position),
  connect: (from, to) => useDesignStore.getState().connect(from, to),
  remove: (nodeIds, edgeKeys) => useDesignStore.getState().remove(nodeIds, edgeKeys),
  select: (nodeId) => useDesignStore.getState().select(nodeId),
};

export function App() {
  useHistoryShortcuts();
  const design = useDesignStore((state) => state.design);
  const addNode = useDesignStore((state) => state.addNode);
  const updateNode = useDesignStore((state) => state.updateNode);
  const setDesign = useDesignStore((state) => state.setDesign);
  const selected = useDesignStore((state) => state.design.nodes.find((node) => node.id === state.selectedId));
  // The simulation runs the design while it is valid, and restarts only when something it
  // simulates changes; moving a node does not restart it.
  const { runnable, problems } = useCheckedDesign(design);
  const simulation = useSimulation(runnable);
  const { metrics, error } = simulation;

  return (
    <main
      style={{
        fontFamily: "system-ui, sans-serif",
        height: "100vh",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 24,
          padding: "8px 16px",
          borderBottom: "1px solid #e5e7eb",
          fontSize: 14,
        }}
      >
        <strong>System Design Interactive</strong>
        <span title="What the design would cost per month, at representative prices (initial estimates)">
          {formatMonthly(designCost(design).monthly)}
        </span>
        {runnable && <RunControls key={simulation.runNumber} design={runnable} simulation={simulation} />}
        {metrics && (
          <>
            <span>t = {metrics.timeSeconds.toFixed(1)} s</span>
            <span>{metrics.throughputPerSecond.toFixed(0)} req/s</span>
            <span>errors {percent(metrics.errorRate)}</span>
            <span>
              p50 / p99{" "}
              {metrics.latency ? `${ms(metrics.latency.p50Ms)} / ${ms(metrics.latency.p99Ms)}` : "-"}
            </span>
            <span style={{ color: "#6b7280" }}>last {metrics.windowSeconds.toFixed(0)} s</span>
          </>
        )}
        {error && <span role="alert">Simulation error: {error}</span>}
      </header>
      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        <aside
          style={{
            width: 220,
            padding: 12,
            borderRight: "1px solid #e5e7eb",
            display: "flex",
            flexDirection: "column",
            gap: 16,
            overflowY: "auto",
          }}
        >
          <HistoryButtons />
          <Palette onAdd={addNode} />
          <Problems problems={problems} />
          <FileActions design={design} onLoad={setDesign} />
        </aside>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ flex: 1, minHeight: 0 }}>
            <DesignCanvas
              design={design}
              selectedId={selected?.id}
              live={simulation.live}
              editing={editing}
            />
          </div>
          {runnable && <Charts history={simulation.history} />}
        </div>
        {selected && (
          <aside style={{ width: 260, padding: 12, borderLeft: "1px solid #e5e7eb", overflowY: "auto" }}>
            <Inspector
              key={selected.id}
              node={selected}
              onChange={updateNode}
              onDelete={() => editing.remove([selected.id], [])}
              onClose={() => editing.select(undefined)}
            />
          </aside>
        )}
      </div>
    </main>
  );
}
