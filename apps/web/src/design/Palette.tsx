import { formatMonthly, nodeCost } from "@sdi/engine";
import type { Annotation, SketchComponent } from "@sdi/schema";
import { Icon, type IconName, NODE_ICON } from "../ui/Icon";
import { type NodeKind, startingNode, useDesignStore } from "./design-store";
import { NODE_KIND } from "./node-kinds";
import { DRAWN_ONLY, SKETCH_KIND } from "./sketch-kinds";

/** The drag-and-drop data type that carries a component kind from the palette to the canvas. */
export const NODE_KIND_DRAG_TYPE = "application/x-sdi-node-kind";

/** The drag-and-drop data type that carries an annotation kind (note or boundary) to the canvas. */
export const ANNOTATION_DRAG_TYPE = "application/x-sdi-annotation";

/** The drag-and-drop data type that carries a planned component (such as "cdn") to the canvas. */
export const SKETCH_DRAG_TYPE = "application/x-sdi-sketch";

/** Things that can be drawn on the canvas to explain a design, without being simulated. */
const ANNOTATIONS: { kind: Annotation["kind"]; icon: IconName; label: string; description: string }[] = [
  { kind: "note", icon: "file", label: "Note", description: "Text on the canvas" },
  { kind: "boundary", icon: "fit", label: "Boundary", description: "A labelled box, such as a region" },
];

const GROUPS: { title: string; kinds: NodeKind[] }[] = [
  { title: "Traffic", kinds: ["clients"] },
  { title: "Edge", kinds: ["dns", "load_balancer", "api_gateway", "cdn"] },
  { title: "Compute", kinds: ["server", "server_group", "function"] },
  { title: "Data", kinds: ["cache", "database", "nosql_database", "search_index", "object_storage"] },
  { title: "Background work", kinds: ["queue", "stream", "worker"] },
  { title: "Outside", kinds: ["external_service"] },
];

/** What a component costs per month with its starting settings. */
function startingPrice(kind: NodeKind): string {
  if (kind === "external_service") return "per call";
  if (kind === "function") return "per request";
  const monthly = nodeCost(startingNode(kind, kind)).monthly;
  return monthly === 0 ? "free" : formatMonthly(monthly).replace("/month", "");
}

/**
 * The components that can be added, grouped by role, with their starting monthly price. Drag one onto
 * the canvas or click it. With `allowed`, only those kinds are listed (a problem's components);
 * without, every kind is, plus the ones arriving later.
 */
export function ComponentList({
  onAdd,
  allowed,
}: {
  onAdd: (kind: NodeKind) => void;
  allowed?: readonly NodeKind[];
}) {
  const groups = GROUPS.map((group) => ({
    ...group,
    kinds: group.kinds.filter((kind) => !allowed || allowed.includes(kind)),
  })).filter((group) => group.kinds.length > 0);
  return (
    <>
      {groups.map((group) => (
        <div key={group.title} className="pal-group">
          <span className="caption">{group.title}</span>
          {group.kinds.map((kind) => {
            const { label, description } = NODE_KIND[kind];
            return (
              <button
                key={kind}
                type="button"
                className="pal-item"
                data-kind={kind}
                title={`Drag onto the canvas, or click to add a ${label.toLowerCase()}`}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData(NODE_KIND_DRAG_TYPE, kind);
                  event.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => onAdd(kind)}
              >
                <span className="pal-icon">
                  <Icon name={NODE_ICON[kind]} />
                </span>
                <span>
                  <span className="pal-name" style={{ display: "block" }}>
                    {label}
                  </span>
                  <span className="pal-desc">{description}</span>
                </span>
                <span className="pal-price">{startingPrice(kind)}</span>
              </button>
            );
          })}
        </div>
      ))}
      <div className="pal-group">
        <span className="caption">Annotate · not simulated</span>
        {ANNOTATIONS.map(({ kind, icon, label, description }) => (
          <button
            key={kind}
            type="button"
            className="pal-item"
            title={`Drag onto the canvas, or click to add a ${label.toLowerCase()}`}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData(ANNOTATION_DRAG_TYPE, kind);
              event.dataTransfer.effectAllowed = "copy";
            }}
            onClick={() => useDesignStore.getState().addAnnotation(kind)}
          >
            <span className="pal-icon">
              <Icon name={icon} />
            </span>
            <span>
              <span className="pal-name" style={{ display: "block" }}>
                {label}
              </span>
              <span className="pal-desc">{description}</span>
            </span>
            <span className="pal-price">free</span>
          </button>
        ))}
      </div>
      {!allowed && (
        <div className="pal-group">
          <span className="caption">Plan · drawn, not simulated</span>
          <div className="pal-sketches">
            {DRAWN_ONLY.map((component: SketchComponent) => {
              const { label, description, icon } = SKETCH_KIND[component];
              return (
                <button
                  key={component}
                  type="button"
                  className="pal-sketch"
                  title={`${description}. Drag onto the canvas, or click to add one.`}
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.setData(SKETCH_DRAG_TYPE, component);
                    event.dataTransfer.effectAllowed = "copy";
                  }}
                  onClick={() => useDesignStore.getState().addAnnotation("sketch", undefined, component)}
                >
                  <Icon name={icon} small />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

/** The note under every component list: what the prices cover. */
export function PriceNote() {
  return (
    <div className="section" style={{ borderTop: "1px solid var(--line)", borderBottom: 0 }}>
      <p className="hint">
        Monthly prices for the starting size, at representative rates. Machines only: data transfer and
        storage are not included.
      </p>
    </div>
  );
}

/** The sandbox's left panel: every component. */
export function Palette({ onAdd }: { onAdd: (kind: NodeKind) => void }) {
  return (
    <aside className="side side-left" aria-label="Components">
      <div className="panel-head">
        <h2 className="heading">Components</h2>
      </div>
      <div className="side-scroll">
        <ComponentList onAdd={onAdd} />
      </div>
      <PriceNote />
    </aside>
  );
}
