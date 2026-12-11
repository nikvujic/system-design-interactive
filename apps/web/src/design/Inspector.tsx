import { formatMonthly, nodeCost } from "@sdi/engine";
import { type JsonSchema, type Node, nodeJsonSchema } from "@sdi/schema";
import { type ReactNode, useMemo, useState } from "react";
import { editableFields, editNode, optionLabel, variantOf } from "./form";

const TYPE_TITLE: Record<Node["type"], string> = {
  clients: "Clients",
  load_balancer: "Load balancer",
  server: "Server",
  database: "Database",
  cache: "Cache",
};

/**
 * Edits the selected node. The form is generated from the node type's schema (labels, help text,
 * units and limits come from the schema's field descriptions), so new node types need no changes
 * here. A value is applied when the input loses focus or Enter is pressed, and only if the node
 * schema accepts it; otherwise the reason is shown under the field.
 */
export function Inspector({
  node,
  onChange,
  onDelete,
  onClose,
}: {
  node: Node;
  onChange: (node: Node) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const schema = useMemo(() => nodeJsonSchema(node.type), [node.type]);
  const cost = nodeCost(node);
  // Errors belong to the node version they were found on; once the node changes (an accepted
  // edit, or undo) they no longer apply.
  const [rejected, setRejected] = useState<{ node: Node; errors: Map<string, string> }>();
  const errors = rejected?.node === node ? rejected.errors : new Map<string, string>();

  const commit = (path: string[], value: unknown) => {
    const result = editNode(node, path, value);
    if (result.ok) {
      setRejected(undefined);
      onChange(result.node);
    } else {
      setRejected({ node, errors: result.errors });
    }
  };

  const renderField = (path: string[], field: JsonSchema, value: unknown): ReactNode => {
    const key = path.join(".");
    if (field.oneOf) {
      const variant = variantOf(field, value);
      return (
        <fieldset key={key} style={{ border: "1px solid #e5e7eb", borderRadius: 6, padding: 8, margin: 0 }}>
          <legend style={{ fontSize: 12, fontWeight: 600 }}>{field.title ?? key}</legend>
          <Help text={field.description} />
          <select
            aria-label={field.title ?? key}
            value={String(variant?.properties?.kind?.const ?? "")}
            onChange={(event) => {
              const next = field.oneOf?.find((v) => v.properties?.kind?.const === event.target.value);
              if (next) commit(path, { kind: event.target.value, ...next.initial });
            }}
          >
            {field.oneOf.map((option) => {
              const kind = String(option.properties?.kind?.const);
              return (
                <option key={kind} value={kind}>
                  {option.title ?? kind}
                </option>
              );
            })}
          </select>
          <Help text={variant?.description} />
          {variant &&
            editableFields(variant)
              .filter(([name]) => name !== "kind")
              .map(([name, sub]) =>
                renderField([...path, name], sub, (value as Record<string, unknown>)[name]),
              )}
        </fieldset>
      );
    }
    if (field.enum) {
      return (
        <label key={key} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <Label field={field} name={key} />
          <select
            value={String(value ?? field.default)}
            onChange={(event) => commit(path, event.target.value)}
          >
            {field.enum.map((option) => (
              <option key={option} value={option}>
                {optionLabel(option)}
              </option>
            ))}
          </select>
          <Help text={field.description} />
        </label>
      );
    }
    if (field.const !== undefined) {
      return (
        <div key={key}>
          <Label field={field} name={key} />
          <div style={{ fontSize: 13 }}>{String(value ?? field.const).replaceAll("_", " ")}</div>
          <Help text={field.description} />
        </div>
      );
    }
    if (field.type === "number" || field.type === "integer") {
      return (
        <NumberField
          // A new key when the value changes from outside resets what the input shows.
          key={`${key}=${String(value)}`}
          name={key}
          field={field}
          value={Number(value)}
          error={errors.get(key)}
          onCommit={(next) => commit(path, next)}
        />
      );
    }
    return null;
  };

  return (
    <section
      aria-label="Inspector"
      style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 13 }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 11, textTransform: "uppercase", color: "#6b7280" }}>
            {TYPE_TITLE[node.type]}
          </div>
          <strong style={{ fontSize: 15 }}>{node.id}</strong>
          <div style={{ fontSize: 12, color: "#6b7280" }} title="Representative prices (initial estimates)">
            {formatMonthly(cost.monthly)} · {cost.explanation}
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" title="Close">
          ×
        </button>
      </div>
      {editableFields(schema).map(([name, field]) =>
        renderField([name], field, (node as Record<string, unknown>)[name]),
      )}
      {errors.get("") && <p style={{ color: "#991b1b", margin: 0 }}>{errors.get("")}</p>}
      <button type="button" onClick={onDelete} title="Remove this component and its connections (Delete)">
        Delete {TYPE_TITLE[node.type].toLowerCase()}
      </button>
    </section>
  );
}

function Label({ field, name }: { field: JsonSchema; name: string }) {
  return (
    <span style={{ fontSize: 12, fontWeight: 600 }}>
      {field.title ?? name}
      {field.unit && <span style={{ fontWeight: 400, color: "#6b7280" }}> ({field.unit})</span>}
    </span>
  );
}

function Help({ text }: { text: string | undefined }) {
  if (!text) return null;
  return <p style={{ fontSize: 12, color: "#6b7280", margin: "2px 0 4px" }}>{text}</p>;
}

function NumberField(props: {
  name: string;
  field: JsonSchema;
  value: number;
  error: string | undefined;
  onCommit: (value: number) => void;
}) {
  const { field } = props;
  const [text, setText] = useState(String(props.value));
  const commit = () => {
    const value = Number(text);
    if (text.trim() !== "" && value !== props.value) props.onCommit(value);
  };
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <Label field={field} name={props.name} />
      <input
        type="number"
        value={text}
        min={field.minimum ?? field.exclusiveMinimum}
        max={field.maximum}
        step={field.type === "integer" ? 1 : "any"}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
        aria-invalid={props.error !== undefined}
      />
      {props.error ? (
        <span style={{ fontSize: 12, color: "#991b1b" }}>{props.error}</span>
      ) : (
        <Help text={field.description} />
      )}
    </label>
  );
}
