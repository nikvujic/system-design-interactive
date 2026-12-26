import { PROBLEMS } from "@sdi/content";
import { type ClientsNode, type Design, type Node, type SharedRun, workSettings } from "@sdi/schema";
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { DesignCanvas, type DesignEditing } from "./canvas/DesignCanvas";
import { LiveStoreContext } from "./canvas/live-store";
import { ChartsDrawer } from "./charts/Charts";
import { MetricTiles } from "./charts/MetricTiles";
import { RunDock, useRunShortcuts } from "./controls/RunControls";
import { type NodeKind, useDesignStore } from "./design/design-store";
import { useHistoryShortcuts } from "./design/History";
import { Palette } from "./design/Palette";
import { SidePanel } from "./design/SidePanel";
import { useCheckedDesign } from "./design/simulation-design";
import { TopBar } from "./design/TopBar";
import {
  LessonList,
  LessonSidebar,
  lessonFinish,
  StageDiagram,
  StepGuide,
  TaskBanner,
} from "./lessons/LessonPanel";
import { drawingOf, isEmpty, isScene, useCurrentStep } from "./lessons/use-lesson-step";
import { useGreeting, Welcome } from "./lessons/Welcome";
import { keepsLocks, keepsName, nodeLock } from "./problems/locks";
import { useOwnProblems } from "./problems/own-problems";
import { OWN_TARGETS_ID, ownTargetsProblem } from "./problems/own-targets";
import { ProblemMaker } from "./problems/ProblemMaker";
import { ProblemList, ProblemPanel } from "./problems/ProblemPanel";
import { ResultSheet } from "./problems/ResultSheet";
import { useCheck } from "./problems/use-check";
import { findProblem, useOpenLesson, useOpenProblem, useWorkspaceStore } from "./problems/workspace-store";
import { ShareSheet } from "./share/ShareSheet";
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
  addNode,
  addAnnotation: (kind, position, sketch) => useDesignStore.getState().addAnnotation(kind, position, sketch),
  updateAnnotation: (annotation) => useDesignStore.getState().updateAnnotation(annotation),
  labelLink: (linkKey, label) => useDesignStore.getState().labelLink(linkKey, label),
  duplicateNode: (id) => {
    useDesignStore.getState().duplicateNode(id);
  },
  inspect: () => useLayoutStore.getState().setSideTab("inspect"),
};

/** A recorded design as the canvas shows it now: moving cards and writing notes is not part of a run. */
function laidOut(recorded: Design, shown: Design): Design {
  const positions = new Map(shown.nodes.map((node) => [node.id, node.position]));
  return {
    ...recorded,
    nodes: recorded.nodes.map((node) => ({ ...node, position: positions.get(node.id) })),
    annotations: shown.annotations,
    links: shown.links,
    targets: shown.targets,
  };
}

/** Adds a component; in a problem, its work takes as long as the problem says. */
function addNode(kind: NodeKind, position?: { x: number; y: number }) {
  const problem = openProblem();
  useDesignStore.getState().addNode(kind, position, problem && workSettings(problem, kind));
}

/** The problem being solved right now, read when an edit happens. */
function openProblem() {
  return findProblem(useWorkspaceStore.getState().open);
}

/** Applies a node edit unless it changes a setting the open problem locks. */
function updateNode(node: Node, group?: string) {
  const before = useDesignStore.getState().design.nodes.find((n) => n.id === node.id);
  if (before && !keepsLocks(openProblem(), before, node)) return;
  useDesignStore.getState().updateNode(node, group);
}

export function App() {
  useHistoryShortcuts();
  const design = useDesignStore((state) => state.design);
  const setDesign = useDesignStore((state) => state.setDesign);
  const loads = useDesignStore((state) => state.loads);
  const selected = useDesignStore((state) => state.design.nodes.find((node) => node.id === state.selectedId));
  // What the canvas has selected, which can also be an annotation; the inspector shows components only.
  const selectedId = useDesignStore((state) => state.selectedId);
  const selectedEdge = useDesignStore((state) => state.selectedEdge);
  const edgeIndex = design.edges.findIndex((edge) => `${edge.from}->${edge.to}` === selectedEdge);
  const problem = useOpenProblem();
  const openLesson = useOpenLesson();
  const choosing = useWorkspaceStore((state) => state.choosing);
  const greeting = useGreeting(design);
  const check = useCheck();
  const solving = problem && !choosing ? problem : undefined;
  const learning = openLesson && !choosing ? openLesson : undefined;
  const done = check.state.status === "done" ? check.state : undefined;
  // A passed check of a problem's last phase marks the problem solved, once, when its result arrives.
  useEffect(() => {
    const lastPhase = done && done.problem.phaseIndex === done.problem.phaseCount - 1;
    const ownTargets = done?.problem.id === OWN_TARGETS_ID;
    if (lastPhase && !ownTargets && done.outcome.kind === "checked" && done.outcome.result.passed) {
      useWorkspaceStore.getState().markSolved(done.problem.id);
    }
  }, [done]);
  // Opening another problem, or the sandbox, drops a check of the previous one.
  const { close: closeCheck } = check;
  const solvingId = solving?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the check closes when the open problem, lesson or list changes.
  useEffect(() => closeCheck(), [solvingId, openLesson?.id, choosing]);
  const position = PROBLEMS.findIndex((p) => p.id === solvingId);
  const nextProblem = position >= 0 ? PROBLEMS[position + 1] : undefined;
  const makingProblem = useOwnProblems((state) => state.making);
  const { setMaking } = useOwnProblems.getState();
  /** The run when Share was pressed, shown in the sheet until it closes. */
  const [sharing, setSharing] = useState<{ design: Design; recording: SharedRun | undefined }>();
  const closeShare = useCallback(() => setSharing(undefined), []);
  const closeMaker = useCallback(() => setMaking(false), [setMaking]);
  const { leftWidth, rightWidth, rightCollapsed, sideTab, setSideTab } = useLayoutStore();
  // The simulation runs the design while it is valid, and restarts only when something it
  // simulates changes; moving a node or changing traffic does not restart it.
  const { runnable, problems, rates } = useCheckedDesign(design);
  const simulation = useSimulation(runnable, rates, loads);
  // While a lesson or problem is being chosen, the design behind the list is only a backdrop: its run
  // pauses and its controls are off, and going back to it carries on where it was. Opening something else
  // directly, as the links between lessons and problems do, pauses too: pressing play is often the first task.
  // Services taken down by hand come back.
  const controllable = choosing ? undefined : runnable;
  const leaveRun = useRef(() => {});
  leaveRun.current = () => {
    simulation.pause();
    simulation.endOutages();
  };
  const open = useWorkspaceStore((state) => state.open);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the run pauses when another lesson or problem opens.
  useEffect(() => leaveRun.current(), [choosing, open]);
  // A design loaded from the top bar starts with its services working, even if their names are the same. A
  // guide's example goes on with the outage its step may be about.
  const loadDesign = (next: Design) => {
    setDesign(next);
    simulation.endOutages();
  };
  const share = async () => {
    const recording = await simulation.recording();
    setSharing({
      design,
      recording: recording && { ...recording, design: laidOut(recording.design, design) },
    });
  };
  const renameNode = (id: string, name: string) => {
    const refused = useDesignStore.getState().renameNode(id, name);
    if (refused === undefined) simulation.renameOutage(id, name);
    return refused;
  };
  useRunShortcuts(simulation, controllable !== undefined);
  // A lesson's steps, or the open problem's guide once the learner asks for it.
  const walkthrough = learning ?? (solving && { ...solving, steps: solving.guide });
  const current = useCurrentStep(walkthrough, design, simulation.metrics);
  const guideLabel = learning ? "Lesson" : "Guide";
  // Lessons taught without components have the canvas free, so their diagrams get the room there.
  const stageWidget = learning?.unlockedComponents?.length === 0 ? current?.step.widget : undefined;
  // A canvas left empty at a step with a drawing gets it when the lesson is opened, and stays clear if cleared later.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only on opening
  useEffect(() => {
    const drawing = current && drawingOf(current.walkthrough, current.index);
    if (drawing && isEmpty(design)) setDesign(drawing);
  }, [walkthrough?.id]);
  // Whether the canvas shows what a step brought, which matters under a diagram and for drawings.
  const scene =
    walkthrough !== undefined &&
    (stageWidget !== undefined || design.nodes.length === 0) &&
    isScene(walkthrough, design);
  // The right panel follows what the learner does: clicking a node or connection shows it in Inspect
  // (see `editing`), and a new step or a finished task brings the steps back into view.
  const stepKey = current ? `${current.walkthrough.id}:${current.index}:${current.done}` : undefined;
  useEffect(() => {
    if (stepKey !== undefined) useLayoutStore.getState().setSideTab("guide");
  }, [stepKey]);
  const clients = design.nodes.filter((node): node is ClientsNode => node.type === "clients");

  return (
    <LiveStoreContext value={simulation.live}>
      <div
        className="app"
        style={{ "--left-w": `${leftWidth}px`, "--inspector-w": `${rightWidth}px` } as CSSProperties}
      >
        <TopBar
          design={design}
          problem={problem}
          lesson={openLesson}
          onLoad={loadDesign}
          onShare={runnable && !choosing ? share : undefined}
        >
          {solving && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={check.state.status === "running"}
              onClick={() => check.start(solving, design)}
              title="Run every scenario with every seed and compare the results with the targets"
              aria-label={check.state.status === "running" ? "Checking…" : "Check solution"}
            >
              <Icon name="check" small />
              <span className="btn-text">
                {check.state.status === "running" ? "Checking…" : "Check solution"}
              </span>
            </button>
          )}
        </TopBar>
        {done && done.problem.id === solving?.id && (
          <ResultSheet
            problem={done.problem}
            outcome={done.outcome}
            onClose={check.close}
            onNext={
              done.problem.phaseIndex < done.problem.phaseCount - 1
                ? () => {
                    check.close();
                    useWorkspaceStore.getState().advancePhase(done.problem.id);
                  }
                : nextProblem &&
                  (() => {
                    check.close();
                    useWorkspaceStore.getState().openProblem(nextProblem.id);
                  })
            }
          />
        )}
        {done && done.problem.id === OWN_TARGETS_ID && !problem && !openLesson && !choosing && (
          <ResultSheet problem={done.problem} outcome={done.outcome} onClose={check.close} />
        )}
        {sharing && <ShareSheet {...sharing} onClose={closeShare} />}
        {makingProblem && !problem && !openLesson && !choosing && (
          <ProblemMaker
            design={design}
            onLoad={(next) => {
              closeMaker();
              loadDesign(next);
            }}
            onClose={closeMaker}
          />
        )}
        <div className={rightCollapsed ? "app-body panel-collapsed" : "app-body"}>
          <PanelResizer side="left" />
          {!rightCollapsed && <PanelResizer side="right" />}
          {choosing === "problem" ? (
            <ProblemList />
          ) : choosing === "lesson" ? (
            <LessonList />
          ) : openLesson ? (
            <LessonSidebar lesson={openLesson} onAdd={addNode} />
          ) : problem ? (
            <ProblemPanel
              // A new phase or problem starts at its brief, with its hints hidden.
              key={`${problem.id}#${problem.phaseIndex}`}
              problem={problem}
              onAdd={addNode}
            />
          ) : (
            <Palette onAdd={addNode} />
          )}
          <main className="center">
            <div
              className={[
                "canvas-area",
                scene && stageWidget && "scene-behind",
                scene && design.nodes.length === 0 && "lesson-drawing",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <DesignCanvas
                design={design}
                selectedId={selectedId}
                loads={loads}
                live={simulation.live}
                // Behind the list, the design stays as it is.
                {...(!choosing && { editing })}
              />
              {choosing && (
                <div className="canvas-choosing">
                  <p className="hint">
                    {choosing === "lesson"
                      ? "Choose a lesson from the list on the left. Each keeps its own progress and design."
                      : "Choose a problem from the list on the left. Each keeps its own design."}
                  </p>
                </div>
              )}
              <div className="canvas-overlays">
                {greeting && <Welcome />}
                {solving && (
                  <span className="canvas-tag">
                    <Icon name="lock" small /> Practice run · nodes marked "Set by problem" stay as they are
                  </span>
                )}
                {current && <TaskBanner current={current} tab={guideLabel} />}
                {stageWidget && current && (
                  <StageDiagram
                    key={`${current.walkthrough.id}:${current.index}`}
                    title={current.step.title}
                    widget={stageWidget}
                  />
                )}
                {!choosing && design.nodes.length > 0 && problems.length > 0 && (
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
                )}
              </div>
              {learning?.unlockedComponents?.length === 0 &&
                !stageWidget &&
                design.nodes.length === 0 &&
                design.annotations.length === 0 && (
                  <section className="canvas-empty">
                    <h2 className="heading">{learning.title}</h2>
                    <p className="hint">
                      This lesson works through questions and diagrams in the Lesson panel on the right.
                    </p>
                  </section>
                )}
              {design.nodes.length === 0 && design.annotations.length === 0 && !learning && (
                <section className="canvas-empty">
                  <h2 className="heading">Start a design</h2>
                  <p className="hint">
                    {solving
                      ? "Drag components from the Components tab onto the canvas and connect them, or go back to the problem's starting design from the top bar."
                      : "Drag Clients from the list on the left onto the canvas, then a Server, and drag from the right edge of one to the left edge of the other to connect them. Or load an example from the top bar."}
                  </p>
                </section>
              )}
            </div>
            <RunDock
              clients={clients}
              running={controllable !== undefined}
              simulation={simulation}
              onRateChange={(node, requestsPerSecond) => updateNode({ ...node, requestsPerSecond })}
            />
            <MetricTiles
              design={design}
              metrics={simulation.metrics}
              history={simulation.history}
              targets={solving ? solving.targets : !problem && !openLesson ? design.targets : undefined}
            />
            <ChartsDrawer history={simulation.history} traces={simulation.traces} />
          </main>
          <SidePanel
            design={design}
            selected={selected}
            selectedEdge={edgeIndex >= 0 ? edgeIndex : undefined}
            collapsed={rightCollapsed}
            onCollapse={useLayoutStore.getState().setRightCollapsed}
            onChange={updateNode}
            onDelete={(id) => editing.remove([id], [])}
            onRename={
              selected && !keepsName(openLesson ?? problem, selected.id)
                ? (id, name) =>
                    // A name the lesson or problem uses would bring its locks and steps onto this node.
                    keepsName(openLesson ?? problem, name)
                      ? `"${name}" is the name of a component in this ${openLesson ? "lesson" : "problem"}`
                      : renameNode(id, name)
                : undefined
            }
            onOutage={controllable && simulation.setOutage}
            onSlow={controllable && simulation.setSlowerBy}
            onDeleteEdge={(key) => editing.remove([], [key])}
            ownTargets={
              !problem && !openLesson
                ? {
                    onChange: (targets) => useDesignStore.getState().setTargets(targets),
                    onCheck: () => {
                      // The current design, with its latest traffic and targets; it runs if `runnable` does.
                      const own = runnable && ownTargetsProblem(design);
                      if (own) check.start(own, design);
                    },
                    checking: check.state.status === "running",
                    canRun: runnable !== undefined,
                    onMakeProblem: () => setMaking(true),
                  }
                : undefined
            }
            note={
              choosing &&
              (choosing === "lesson"
                ? "Choose a lesson on the left. Its steps, and the settings of what you select, show here."
                : "Choose a problem on the left. Its guide, and the settings of what you select, show here.")
            }
            guide={
              current && {
                label: guideLabel,
                content: (
                  <StepGuide
                    current={current}
                    onLoad={(next, scene) => {
                      // A step's own design is a new situation; an example keeps the outage its step is about.
                      if (scene) simulation.endOutages();
                      setDesign(next);
                    }}
                    finish={
                      learning
                        ? lessonFinish(learning)
                        : { label: "Check solution", action: () => solving && check.start(solving, design) }
                    }
                    onClose={
                      solving && (() => useWorkspaceStore.getState().closeGuide(current.walkthrough.id))
                    }
                    widgetOnCanvas={stageWidget !== undefined}
                  />
                ),
              }
            }
            tab={sideTab}
            onTab={setSideTab}
          />
        </div>
      </div>
    </LiveStoreContext>
  );
}
