import { formatMonthly, nodeCost } from "@sdi/engine";
import { type Design, type Node, nodePlaces, type Target } from "@sdi/schema";
import { type ReactNode, useState } from "react";
import { useLiveMetrics } from "../canvas/live-store";
import { liveCost } from "../charts/MetricTiles";
import { useOpenProblem } from "../problems/workspace-store";
import { Icon } from "../ui/Icon";
import type { SideTab } from "../ui/layout-store";
import { ConnectionInspector } from "./ConnectionInspector";
import { Inspector } from "./Inspector";
import { OwnTargets } from "./OwnTargets";
import { DEFAULT_ANSWER_KB, TrafficEstimate } from "./TrafficEstimate";

/**
 * The panel on the right. It is always there, so selecting a node never opens or closes anything
 * and the canvas never jumps: the Inspect tab shows the selected node or connection, otherwise an
 * overview of the whole design. During a lesson, or a problem's guide, another tab holds its steps.
 * The panel can be folded to a thin strip to give the canvas the full width.
 */
export function SidePanel({
  design,
  selected,
  selectedEdge,
  onDeleteEdge,
  collapsed,
  onCollapse,
  onChange,
  onDelete,
  onRename,
  onOutage,
  onSlow,
  guide,
  note,
  tab = "inspect",
  onTab,
  ownTargets,
}: {
  design: Design;
  selected: Node | undefined;
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  /** `group` marks edits that undo treats as one step. */
  onChange: (node: Node, group?: string) => void;
  onDelete: (id: string) => void;
  /** Renames a node, or is left out for a node whose name is kept; see `Inspector`. */
  onRename?: ((id: string, name: string) => string | undefined) | undefined;
  /** Takes an external service down in the running simulation, or brings it back. */
  onOutage?: (id: string, down: boolean) => void;
  onSlow?: (id: string, factor: number) => void;
  /** The selected connection's index in `design.edges`, shown when no node is selected. */
  selectedEdge?: number;
  onDeleteEdge: (edgeKey: string) => void;
  /** The steps of a lesson or problem guide, with the tab's name. */
  guide?: { label: string; content: ReactNode } | undefined;
  /** Shown instead of the Inspect tab's content while there is nothing to inspect, such as when choosing a lesson. */
  note?: string | false | undefined;
  tab?: SideTab;
  onTab?: (tab: SideTab) => void;
  /** In the Sandbox: setting the design's own targets and checking it against them. */
  ownTargets?: {
    onChange: (targets: Target[]) => void;
    onCheck: () => void;
    checking: boolean;
    canRun: boolean;
    onMakeProblem?: () => void;
  };
}) {
  // Kept here, so that it survives selecting a component and coming back.
  const [answerKb, setAnswerKb] = useState(DEFAULT_ANSWER_KB);
  const shown: SideTab = guide ? tab : "inspect";
  const edge = selectedEdge === undefined ? undefined : design.edges[selectedEdge];
  if (collapsed) {
    return (
      <aside className="side side-right collapsed-strip" aria-label="Side panel">
        <button
          type="button"
          className="icon-btn"
          aria-label="Show the side panel"
          title="Show the side panel"
          onClick={() => onCollapse(false)}
        >
          <Icon name="panel" />
        </button>
      </aside>
    );
  }

  return (
    <aside className="side side-right" aria-label="Side panel">
      <div className="tabs">
        <div role="tablist" aria-label="Panel" style={{ display: "flex", gap: 2 }}>
          {guide && (
            <button
              type="button"
              role="tab"
              className="tab"
              aria-selected={shown === "guide"}
              onClick={() => onTab?.("guide")}
            >
              <Icon name="book" small />
              {guide.label}
            </button>
          )}
          <button
            type="button"
            role="tab"
            className="tab"
            aria-selected={shown === "inspect"}
            onClick={() => onTab?.("inspect")}
          >
            Inspect
          </button>
        </div>
        <span className="spacer" />
        <button
          type="button"
          className="icon-btn"
          style={{ alignSelf: "center" }}
          aria-label="Hide the side panel"
          title="Hide the side panel"
          onClick={() => onCollapse(true)}
        >
          <Icon name="panel" />
        </button>
      </div>
      <div className="side-scroll" role="tabpanel" aria-label={shown === "guide" ? guide?.label : "Inspect"}>
        {shown === "guide" ? (
          guide?.content
        ) : note ? (
          <p className="hint section" style={{ borderBottom: 0 }}>
            {note}
          </p>
        ) : selected ? (
          <Inspector
            key={selected.id}
            node={selected}
            fetchesData={design.edges.some((edge) => edge.from === selected.id)}
            onChange={onChange}
            onDelete={() => onDelete(selected.id)}
            onRename={onRename && ((name) => onRename(selected.id, name))}
            onOutage={onOutage && ((down) => onOutage(selected.id, down))}
            zoneServers={zoneServers(design, selected)}
            onZoneOutage={
              onOutage &&
              ((down) => {
                for (const id of zoneServers(design, selected)) onOutage(id, down);
              })
            }
            onSlow={onSlow && ((factor) => onSlow(selected.id, factor))}
          />
        ) : edge && selectedEdge !== undefined ? (
          <ConnectionInspector
            design={design}
            edge={edge}
            index={selectedEdge}
            onDelete={() => onDeleteEdge(`${edge.from}->${edge.to}`)}
          />
        ) : (
          <Overview design={design} ownTargets={ownTargets} answerKb={answerKb} onAnswerKb={setAnswerKb} />
        )}
      </div>
    </aside>
  );
}

/** What each component costs, counting what is paid by use at the moment, as the cost tile does. */
function MonthlyCost({ design }: { design: Design }) {
  const metrics = useLiveMetrics();
  const billed = design.nodes
    .map((node) => ({ ...nodeCost(node), monthly: liveCost({ ...design, nodes: [node] }, metrics) }))
    .filter((node) => node.monthly > 0);
  return (
    <div className="section">
      <span className="caption">Monthly cost</span>
      {billed.map((node) => (
        <div key={node.id} className="cost-row" title={node.explanation}>
          <span>{node.id}</span>
          <b>{formatMonthly(node.monthly)}</b>
        </div>
      ))}
      <div className="cost-row" style={{ borderTop: "1px solid var(--line)", marginTop: 4, paddingTop: 6 }}>
        <span>Total</span>
        <b>{formatMonthly(liveCost(design, metrics))}</b>
      </div>
      <p className="hint" style={{ marginTop: 6 }}>
        The price of running the components, at representative rates. A cost target is checked against this,
        as an average over the check.
      </p>
    </div>
  );
}

/** With nothing selected: what the design costs, part by part, and how to work with the canvas. */
function Overview({
  design,
  ownTargets,
  answerKb,
  onAnswerKb,
}: {
  design: Design;
  answerKb: number;
  onAnswerKb: (kb: number) => void;
  ownTargets?: {
    onChange: (targets: Target[]) => void;
    onCheck: () => void;
    checking: boolean;
    canRun: boolean;
    onMakeProblem?: () => void;
  };
}) {
  return (
    <section aria-label="Design overview">
      <div className="insp-head">
        <span className="insp-icon">
          <Icon name="fit" />
        </span>
        <h2 className="heading">This design</h2>
        <span />
        <span className="caption" style={{ gridColumn: "2 / -1" }}>
          {design.nodes.length === 1 ? "1 component" : `${design.nodes.length} components`} ·{" "}
          {design.edges.length === 1 ? "1 connection" : `${design.edges.length} connections`}
        </span>
      </div>
      <MonthlyCost design={design} />
      <TrafficEstimate design={design} answerKb={answerKb} onAnswerKb={onAnswerKb} />
      {ownTargets && <OwnTargets targets={design.targets ?? []} {...ownTargets} />}
      {ownTargets?.onMakeProblem && (
        <div className="section">
          <span className="caption">Make a problem</span>
          <p className="hint">Turn this design into a problem for someone else to solve.</p>
          <button type="button" className="btn" style={{ marginTop: 8 }} onClick={ownTargets.onMakeProblem}>
            <Icon name="plus" small /> Make a problem
          </button>
        </div>
      )}
      <div className="section" style={{ borderBottom: 0 }}>
        <span className="caption">Working with the canvas</span>
        <ul className="hint" style={{ paddingLeft: 16, display: "grid", gap: 4 }}>
          <li>
            Drag components from {useOpenProblem() ? "the Components tab" : "the list"} on the left onto the
            canvas, or click one to add it.
          </li>
          <li>
            Connect two components by dragging from the right edge of one to the left edge of the other.
          </li>
          <li>Select a component to see its live numbers and change its settings here.</li>
          <li>Delete or Backspace removes what is selected. Ctrl+Z undoes it.</li>
        </ul>
      </div>
    </section>
  );
}

/**
 * The servers in the same zone of the same region as `node`, itself included; none when it is not a
 * server in a zone. A server's region is its place, which it usually takes from its load balancer.
 */
function zoneServers(design: Design, node: Node): string[] {
  if (node.type !== "server" || node.zone === "none") return [];
  const places = nodePlaces(design);
  const place = places.get(node.id) ?? "none";
  // A server whose zone was not chosen runs in zone a.
  return design.nodes
    .filter(
      (n) =>
        n.type === "server" &&
        (n.zone === "none" ? "a" : n.zone) === node.zone &&
        (places.get(n.id) ?? "none") === place,
    )
    .map((n) => n.id);
}
