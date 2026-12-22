import type { Annotation, Node } from "@sdi/schema";
import { NodeToolbar, Position } from "@xyflow/react";
import { createContext, useContext } from "react";
import { editNode } from "../design/form";
import { isSettingLocked, nodeLock } from "../problems/locks";
import { useOpenLesson, useOpenProblem } from "../problems/workspace-store";
import { Icon } from "../ui/Icon";

/** What the selected node's toolbar can do to the design. */
export interface NodeActions {
  update(node: Node): void;
  remove(id: string): void;
  /** Saves a note's text or a boundary's label or size. */
  updateAnnotation(annotation: Annotation): void;
  /** Saves the label of a link to or from a planned component, by its `from->to` key. */
  labelLink(linkKey: string, label: string): void;
  /** Adds a copy of the node with the same settings and connections. */
  duplicate(id: string): void;
  /** Removes a connection or link, by its `from->to` key. */
  removeConnection(key: string): void;
}

export const NodeActionsContext = createContext<NodeActions | undefined>(undefined);

/** The one setting a node's toolbar steps up and down: the setting most often changed while experimenting. */
interface QuickSetting {
  field: string;
  value: number;
  label: string;
  down: number;
  up: number;
}

export function quickSetting(node: Node): QuickSetting | undefined {
  switch (node.type) {
    case "server":
    case "database":
    case "worker":
      return {
        field: "cores",
        value: node.cores,
        label: `${node.cores} ${node.cores === 1 ? "core" : "cores"}`,
        down: node.cores - 1,
        up: node.cores + 1,
      };
    case "nosql_database":
      return {
        field: "machines",
        value: node.machines,
        label: `${node.machines} ${node.machines === 1 ? "machine" : "machines"}`,
        down: node.machines - 1,
        up: node.machines + 1,
      };
    case "search_index":
      return {
        field: "shards",
        value: node.shards,
        label: `${node.shards} ${node.shards === 1 ? "shard" : "shards"}`,
        down: node.shards - 1,
        up: node.shards + 1,
      };
    case "cache":
    case "cdn":
      return {
        field: "capacityItems",
        value: node.capacityItems,
        label: `${node.capacityItems.toLocaleString("en-US")} items`,
        down: Math.max(1, Math.floor(node.capacityItems / 2)),
        up: node.capacityItems * 2,
      };
    default:
      return undefined;
  }
}

/**
 * A small toolbar above the selected node: step its main setting down or up, and delete it. Steps
 * that the node's schema would refuse (such as 0 cores) or that change a setting the problem locks
 * are disabled, and a node the problem sets cannot be deleted. The side panel has every setting.
 */
export function QuickActions({ node }: { node: Node }) {
  const actions = useContext(NodeActionsContext);
  const problem = useOpenProblem();
  const lesson = useOpenLesson();
  if (!actions) return null;
  const setting = quickSetting(node);
  const removable = nodeLock(problem, node.id) !== "node";
  // A copy is a new component, so it must be a kind the open problem or lesson offers.
  const offered = problem ? problem.unlockedComponents : lesson?.unlockedComponents;
  const duplicable = !offered || offered.includes(node.type);
  /** The node after the step, or why the step is not possible. */
  const stepTo = (value: number): { node?: Node; reason?: string } => {
    if (setting && isSettingLocked(problem, node, setting.field)) return { reason: "Set by the problem" };
    if (!setting || value === setting.value) return { reason: "Already at the limit" };
    const result = editNode(node, [setting.field], value);
    return result.ok ? { node: result.node } : { reason: [...result.errors.values()].join(" ") };
  };
  const down = stepTo(setting?.down ?? 0);
  const up = stepTo(setting?.up ?? 0);
  if (!removable && !duplicable && !down.node && !up.node) return null;

  return (
    <NodeToolbar position={Position.Top} offset={14} className="quick-actions">
      {setting && (
        <>
          <button
            type="button"
            className="icon-btn"
            disabled={!down.node}
            onClick={() => down.node && actions.update(down.node)}
            aria-label={`Fewer ${setting.field === "cores" ? "cores" : "items"}`}
            title={down.reason ?? "Step down"}
          >
            <Icon name="minus" small />
          </button>
          <span className="quick-value">{setting.label}</span>
          <button
            type="button"
            className="icon-btn"
            disabled={!up.node}
            onClick={() => up.node && actions.update(up.node)}
            aria-label={`More ${setting.field === "cores" ? "cores" : "items"}`}
            title={up.reason ?? "Step up"}
          >
            <Icon name="plus" small />
          </button>
          {(removable || duplicable) && <span className="divider-v" style={{ height: 18 }} />}
        </>
      )}
      {duplicable && (
        <button
          type="button"
          className="icon-btn"
          onClick={() => actions.duplicate(node.id)}
          aria-label={`Duplicate ${node.id}`}
          title="Add a copy with the same settings and connections"
        >
          <Icon name="duplicate" small />
        </button>
      )}
      {removable && (
        <button
          type="button"
          className="icon-btn danger"
          onClick={() => actions.remove(node.id)}
          aria-label={`Delete ${node.id}`}
          title="Delete (Delete key)"
        >
          <Icon name="trash" small />
        </button>
      )}
    </NodeToolbar>
  );
}
