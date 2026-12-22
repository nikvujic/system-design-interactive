import type { ClientsNode, Design, SharedRun } from "@sdi/schema";
import { useMemo, useState } from "react";
import { DesignCanvas } from "../canvas/DesignCanvas";
import { LiveStoreContext } from "../canvas/live-store";
import { ChartsDrawer } from "../charts/Charts";
import { MetricTiles } from "../charts/MetricTiles";
import { RunDock, simClock, useRunShortcuts } from "../controls/RunControls";
import { useCheckedDesign } from "../design/simulation-design";
import { OutsideWorkspace } from "../problems/workspace-store";
import { useSimulation } from "../simulation/use-simulation";
import { Icon } from "../ui/Icon";
import "../ui/layout.css";
import { designAt, momentsOf } from "./moments";

/**
 * A shared run on its own: the design, which can be looked at but not edited, the run controls and the
 * numbers. A recorded run makes its changes again at the moments they were made, listed over the canvas;
 * without a recording, the traffic can be tried by hand. Used for links and for pages that embed one.
 */
export function Viewer({ run, onEdit }: { run: SharedRun; onEdit: (design: Design) => void }) {
  const recorded = run.changes.length > 0;
  const [tried, setTried] = useState(run.design);
  // A recorded run changes its own design in the worker, so it is given the one it started from.
  const { runnable, rates } = useCheckedDesign(recorded ? run.design : tried);
  const simulation = useSimulation(runnable, rates, 0, run.seed, run.changes);
  useRunShortcuts(simulation, runnable !== undefined);
  const seconds = simulation.metrics?.timeSeconds ?? 0;
  const moments = useMemo(() => momentsOf(run), [run]);
  // The same object until another change is made, so the canvas is not drawn again with every number.
  const made = run.changes.filter((change) => change.at <= seconds * 1_000_000).length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `made` stands for the time.
  const design = useMemo(() => (recorded ? designAt(run, seconds) : tried), [run, recorded, tried, made]);
  const latest = moments.filter((moment) => moment.seconds <= seconds).length - 1;
  const embedded = window.top !== window.self;
  return (
    <OutsideWorkspace value={true}>
      <LiveStoreContext value={simulation.live}>
        <div className="app viewer">
          <header className="topbar">
            <span className="wordmark-text">System Design Interactive</span>
            <span className="spacer" />
            {embedded ? (
              <a className="btn" href={location.href} target="_blank" rel="noopener">
                Open in a new tab
              </a>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onEdit(design)}
                title="Opens a copy in your Sandbox, in place of the design there; undo brings that one back"
              >
                Edit a copy
              </button>
            )}
          </header>
          <main className="center">
            <div className="canvas-area">
              <DesignCanvas design={design} selectedId={undefined} loads={0} live={simulation.live} />
              {moments.length > 0 && (
                <div className="canvas-overlays">
                  <section className="viewer-moments" aria-label="What happens in this run">
                    <span className="caption">What happens</span>
                    <ol>
                      {moments.map((moment, i) => (
                        <li
                          // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes.
                          key={i}
                          aria-current={i === latest ? "step" : undefined}
                          className={i < latest ? "past" : undefined}
                        >
                          <span className="mono">{simClock(moment.seconds)}</span> {moment.text}
                        </li>
                      ))}
                    </ol>
                  </section>
                </div>
              )}
            </div>
            <RunDock
              // The recording sets the traffic, so there is no slider to work against it.
              clients={
                recorded ? [] : tried.nodes.filter((node): node is ClientsNode => node.type === "clients")
              }
              running={runnable !== undefined}
              simulation={simulation}
              onRateChange={(node, requestsPerSecond) =>
                setTried({
                  ...tried,
                  nodes: tried.nodes.map((other) =>
                    other.id === node.id ? { ...node, requestsPerSecond } : other,
                  ),
                })
              }
            />
            <MetricTiles
              design={design}
              metrics={simulation.metrics}
              history={simulation.history}
              targets={design.targets}
            />
            <ChartsDrawer history={simulation.history} traces={simulation.traces} />
          </main>
        </div>
      </LiveStoreContext>
    </OutsideWorkspace>
  );
}

/** Shown in place of the viewer when a link cannot be opened. */
export function BrokenLink({ errors, onOpenApp }: { errors: string[]; onOpenApp: () => void }) {
  return (
    <main className="broken-link">
      <h1 className="brief-title">
        <Icon name="warn" small /> This link can't be opened
      </h1>
      <ul className="hint">
        {errors.slice(0, 5).map((error) => (
          <li key={error}>{error}</li>
        ))}
      </ul>
      <button type="button" className="btn" onClick={onOpenApp}>
        Open the app
      </button>
    </main>
  );
}
