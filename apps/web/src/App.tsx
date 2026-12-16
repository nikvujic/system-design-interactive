import type { ClientsNode } from "@sdi/schema";
import { useState } from "react";
import { DesignCanvas, type DesignEditing } from "./canvas/DesignCanvas";
import { LiveStoreContext } from "./canvas/live-store";
import { ChartsDrawer } from "./charts/Charts";
import { MetricTiles } from "./charts/MetricTiles";
import { RunDock, useRunShortcuts } from "./controls/RunControls";
import { useDesignStore } from "./design/design-store";
import { useHistoryShortcuts } from "./design/History";
import { Palette } from "./design/Palette";
import { SidePanel } from "./design/SidePanel";
import { useCheckedDesign } from "./design/simulation-design";
import { TopBar } from "./design/TopBar";
import { useSimulation } from "./simulation/use-simulation";
import { Icon } from "./ui/Icon";
import "./ui/layout.css";

/**
 * Canvas edits go straight to the design store. Defined once, outside the component, so the canvas
 * always receives the same object and does not re-render because of it.
 */
const editing: DesignEditing = {
  moveNode: (id, position) => useDesignStore.getState().moveNode(id, position),
  connect: (from, to) => useDesignStore.getState().connect(from, to),
  remove: (nodeIds, edgeKeys) => useDesignStore.getState().remove(nodeIds, edgeKeys),
  select: (nodeId) => useDesignStore.getState().select(nodeId),
  updateNode: (node) => useDesignStore.getState().updateNode(node),
  addNode: (kind, position) => useDesignStore.getState().addNode(kind, position),
};

export function App() {
  useHistoryShortcuts();
  const design = useDesignStore((state) => state.design);
  const addNode = useDesignStore((state) => state.addNode);
  const updateNode = useDesignStore((state) => state.updateNode);
  const setDesign = useDesignStore((state) => state.setDesign);
  const loads = useDesignStore((state) => state.loads);
  const selected = useDesignStore((state) => state.design.nodes.find((node) => node.id === state.selectedId));
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  // The simulation runs the design while it is valid, and restarts only when something it
  // simulates changes; moving a node or changing traffic does not restart it.
  const { runnable, problems, rates } = useCheckedDesign(design);
  const simulation = useSimulation(runnable, rates);
  useRunShortcuts(simulation, runnable !== undefined);
  const clients = design.nodes.filter((node): node is ClientsNode => node.type === "clients");

  return (
    <LiveStoreContext value={simulation.live}>
      <div className="app">
        <TopBar design={design} onLoad={setDesign} />
        <div className={panelCollapsed ? "app-body panel-collapsed" : "app-body"}>
          <Palette onAdd={addNode} />
          <main className="center">
            <div className="canvas-area">
              <DesignCanvas
                design={design}
                selectedId={selected?.id}
                loads={loads}
                live={simulation.live}
                editing={editing}
              />
              {design.nodes.length === 0 ? (
                <section className="canvas-empty">
                  <h2 className="heading">Start a design</h2>
                  <p className="hint">
                    Drag Clients from the list on the left onto the canvas, then a Server, and drag from the
                    right edge of one to the left edge of the other to connect them. Or load an example from
                    the top bar.
                  </p>
                </section>
              ) : (
                problems.length > 0 && (
                  <section role="alert" className="canvas-banner hint">
                    <strong style={{ color: "var(--warn)", display: "flex", gap: 6, alignItems: "center" }}>
                      <Icon name="warn" small />
                      The design can't run yet
                    </strong>
                    <ul>
                      {problems.map((problem) => (
                        <li key={problem}>{problem}</li>
                      ))}
                    </ul>
                  </section>
                )
              )}
            </div>
            <RunDock
              clients={clients}
              running={runnable !== undefined}
              simulation={simulation}
              onRateChange={(node, requestsPerSecond) => updateNode({ ...node, requestsPerSecond })}
            />
            <MetricTiles design={design} metrics={simulation.metrics} history={simulation.history} />
            <ChartsDrawer history={simulation.history} />
          </main>
          <SidePanel
            design={design}
            selected={selected}
            collapsed={panelCollapsed}
            onCollapse={setPanelCollapsed}
            onChange={updateNode}
            onDelete={(id) => editing.remove([id], [])}
          />
        </div>
      </div>
    </LiveStoreContext>
  );
}
