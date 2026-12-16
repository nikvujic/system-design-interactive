import { PROBLEMS } from "@sdi/content";
import type { ClientsNode, Node } from "@sdi/schema";
import { type CSSProperties, useEffect, useState } from "react";
import { DesignCanvas, type DesignEditing } from "./canvas/DesignCanvas";
import { LiveStoreContext } from "./canvas/live-store";
import { ChartsDrawer } from "./charts/Charts";
import { MetricTiles } from "./charts/MetricTiles";
import { RunDock, useRunShortcuts } from "./controls/RunControls";
import { useDesignStore } from "./design/design-store";
import { useHistoryShortcuts } from "./design/History";
import { Palette } from "./design/Palette";
import { SidePanel, type SideTab } from "./design/SidePanel";
import { useCheckedDesign } from "./design/simulation-design";
import { TopBar } from "./design/TopBar";
import { LessonGuide, LessonList, LessonSidebar, TaskBanner } from "./lessons/LessonPanel";
import { useLessonStep } from "./lessons/use-lesson-step";
import { keepsLocks, nodeLock } from "./problems/locks";
import { ProblemList, ProblemPanel } from "./problems/ProblemPanel";
import { ResultSheet } from "./problems/ResultSheet";
import { useCheck } from "./problems/use-check";
import { findProblem, useOpenLesson, useOpenProblem, useWorkspaceStore } from "./problems/workspace-store";
import { useSimulation } from "./simulation/use-simulation";
import { Icon } from "./ui/Icon";
import { useLayoutStore } from "./ui/layout-store";
import { PanelResizer } from "./ui/PanelResizer";
import "./ui/layout.css";

/**
 * Canvas edits go straight to the design store. Defined once, outside the component, so the canvas
 * always receives the same object and does not re-render because of it.
 */
const editing: DesignEditing = {
  moveNode: (id, position) => useDesignStore.getState().moveNode(id, position),
  connect: (from, to) => useDesignStore.getState().connect(from, to),
  // A problem's locked nodes stay: removing a selection skips them, along with nothing else.
  remove: (nodeIds, edgeKeys) =>
    useDesignStore.getState().remove(
      nodeIds.filter((id) => nodeLock(openProblem(), id) !== "node"),
      edgeKeys,
    ),
  select: (nodeId) => useDesignStore.getState().select(nodeId),
  selectEdge: (edgeKey) => useDesignStore.getState().selectEdge(edgeKey),
  updateNode: (node) => updateNode(node),
  addNode: (kind, position) => useDesignStore.getState().addNode(kind, position),
};

/** The problem being solved right now, read when an edit happens. */
function openProblem() {
  return findProblem(useWorkspaceStore.getState().open);
}

/** Applies a node edit unless it changes a setting the open problem locks. */
function updateNode(node: Node) {
  const before = useDesignStore.getState().design.nodes.find((n) => n.id === node.id);
  if (before && !keepsLocks(openProblem(), before, node)) return;
  useDesignStore.getState().updateNode(node);
}

export function App() {
  useHistoryShortcuts();
  const design = useDesignStore((state) => state.design);
  const addNode = useDesignStore((state) => state.addNode);
  const setDesign = useDesignStore((state) => state.setDesign);
  const loads = useDesignStore((state) => state.loads);
  const selected = useDesignStore((state) => state.design.nodes.find((node) => node.id === state.selectedId));
  const selectedEdge = useDesignStore((state) => state.selectedEdge);
  const edgeIndex = design.edges.findIndex((edge) => `${edge.from}->${edge.to}` === selectedEdge);
  const problem = useOpenProblem();
  const openLesson = useOpenLesson();
  const choosing = useWorkspaceStore((state) => state.choosing);
  const check = useCheck();
  const solving = problem && !choosing ? problem : undefined;
  const learning = openLesson && !choosing ? openLesson : undefined;
  const done = check.state.status === "done" ? check.state : undefined;
  // A passed check marks the problem it checked as solved, once, when its result arrives.
  useEffect(() => {
    if (done?.outcome.kind === "checked" && done.outcome.result.passed) {
      useWorkspaceStore.getState().markSolved(done.problem.id);
    }
  }, [done]);
  // Opening another problem, or the sandbox, drops a check of the previous one.
  const { close: closeCheck } = check;
  const solvingId = solving?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the check closes when the open problem changes.
  useEffect(() => closeCheck(), [solvingId]);
  const nextProblem = solving ? PROBLEMS[PROBLEMS.findIndex((p) => p.id === solving.id) + 1] : undefined;
  const { leftWidth, rightWidth, rightCollapsed } = useLayoutStore();
  // The simulation runs the design while it is valid, and restarts only when something it
  // simulates changes; moving a node or changing traffic does not restart it.
  const { runnable, problems, rates } = useCheckedDesign(design);
  const simulation = useSimulation(runnable, rates);
  useRunShortcuts(simulation, runnable !== undefined);
  const lessonStep = useLessonStep(learning, design, simulation.metrics);
  const [sideTab, setSideTab] = useState<SideTab>("lesson");
  // The right panel follows what the learner does: selecting something shows it in Inspect, and a
  // new step or a finished task brings the lesson back into view.
  const selectionKey = selected?.id ?? selectedEdge;
  useEffect(() => {
    if (selectionKey !== undefined) setSideTab("inspect");
  }, [selectionKey]);
  const stepKey = lessonStep ? `${lessonStep.lesson.id}:${lessonStep.index}:${lessonStep.done}` : undefined;
  useEffect(() => {
    if (stepKey !== undefined) setSideTab("lesson");
  }, [stepKey]);
  const clients = design.nodes.filter((node): node is ClientsNode => node.type === "clients");

  return (
    <LiveStoreContext value={simulation.live}>
      <div className="app">
        <TopBar design={design} problem={problem} lesson={openLesson} onLoad={setDesign}>
          {solving && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={check.state.status === "running"}
              onClick={() => check.start(solving, design)}
              title="Run every scenario with every seed and compare the results with the targets"
            >
              <Icon name="check" small />
              {check.state.status === "running" ? "Checking…" : "Check solution"}
            </button>
          )}
        </TopBar>
        {done && done.problem.id === solving?.id && (
          <ResultSheet
            problem={done.problem}
            outcome={done.outcome}
            onClose={check.close}
            onNext={
              nextProblem &&
              (() => {
                check.close();
                useWorkspaceStore.getState().openProblem(nextProblem.id);
              })
            }
          />
        )}
        <div
          className={rightCollapsed ? "app-body panel-collapsed" : "app-body"}
          style={{ "--left-w": `${leftWidth}px`, "--inspector-w": `${rightWidth}px` } as CSSProperties}
        >
          <PanelResizer side="left" />
          {!rightCollapsed && <PanelResizer side="right" />}
          {choosing === "problem" ? (
            <ProblemList />
          ) : choosing === "lesson" ? (
            <LessonList />
          ) : openLesson ? (
            <LessonSidebar lesson={openLesson} onAdd={addNode} />
          ) : problem ? (
            <ProblemPanel problem={problem} onAdd={addNode} />
          ) : (
            <Palette onAdd={addNode} />
          )}
          <main className="center">
            <div className="canvas-area">
              <DesignCanvas
                design={design}
                selectedId={selected?.id}
                loads={loads}
                live={simulation.live}
                editing={editing}
              />
              {lessonStep && <TaskBanner current={lessonStep} />}
              {solving && (
                <span className="canvas-tag">
                  <Icon name="lock" small /> Practice run · nodes marked "Set by problem" stay as they are
                </span>
              )}
              {design.nodes.length === 0 ? (
                <section className="canvas-empty">
                  <h2 className="heading">Start a design</h2>
                  <p className="hint">
                    {solving
                      ? "Drag components from the Components tab onto the canvas and connect them, or go back to the problem's starting design from the top bar."
                      : "Drag Clients from the list on the left onto the canvas, then a Server, and drag from the right edge of one to the left edge of the other to connect them. Or load an example from the top bar."}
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
            <MetricTiles
              design={design}
              metrics={simulation.metrics}
              history={simulation.history}
              targets={solving?.targets}
            />
            <ChartsDrawer history={simulation.history} />
          </main>
          <SidePanel
            design={design}
            selected={selected}
            selectedEdge={edgeIndex >= 0 ? edgeIndex : undefined}
            collapsed={rightCollapsed}
            onCollapse={useLayoutStore.getState().setRightCollapsed}
            onChange={updateNode}
            onDelete={(id) => editing.remove([id], [])}
            onDeleteEdge={(key) => editing.remove([], [key])}
            lesson={lessonStep && <LessonGuide current={lessonStep} onLoad={setDesign} />}
            tab={sideTab}
            onTab={setSideTab}
          />
        </div>
      </div>
    </LiveStoreContext>
  );
}
