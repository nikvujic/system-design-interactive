import { EdgeToolbar } from "@xyflow/react";
import { useContext } from "react";
import { Icon } from "../ui/Icon";
import { NodeActionsContext } from "./QuickActions";

/**
 * A small toolbar above a selected connection or link, with its delete button, so removing one
 * does not depend on knowing the Delete key.
 */
export function ConnectionToolbar({
  id,
  x,
  y,
  selected,
}: {
  id: string;
  x: number;
  y: number;
  selected: boolean | undefined;
}) {
  const actions = useContext(NodeActionsContext);
  if (!actions) return null;
  const [from, to] = id.split("->");
  return (
    <EdgeToolbar edgeId={id} x={x} y={y - 14} isVisible={selected ?? false} className="quick-actions">
      <span className="quick-value">
        {from} → {to}
      </span>
      <span className="divider-v" style={{ height: 18 }} />
      <button
        type="button"
        className="icon-btn danger"
        onClick={() => actions.removeConnection(id)}
        aria-label={`Delete the connection from ${from} to ${to}`}
        title="Delete (Delete key)"
      >
        <Icon name="trash" small />
      </button>
    </EdgeToolbar>
  );
}
