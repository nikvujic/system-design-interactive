import { type JsonSchema, type Node, NodeSchema } from "@sdi/schema";

/** Fields every node has that the inspector does not edit as form fields. */
const NOT_EDITABLE = new Set(["id", "type", "position"]);

/** A node type's editable fields, in schema order, from its JSON Schema. */
export function editableFields(schema: JsonSchema): [name: string, field: JsonSchema][] {
  return Object.entries(schema.properties ?? {}).filter(([name]) => !NOT_EDITABLE.has(name));
}

/** The variant of a `oneOf` field whose `kind` matches `value.kind`. */
export function variantOf(field: JsonSchema, value: unknown): JsonSchema | undefined {
  const kind = (value as { kind?: unknown } | undefined)?.kind;
  return field.oneOf?.find((variant) => variant.properties?.kind?.const === kind);
}

/** A copy of `value` with the value at `path` replaced. */
export function setAt(value: unknown, path: readonly string[], replacement: unknown): unknown {
  if (path.length === 0) return replacement;
  const [head, ...rest] = path as [string, ...string[]];
  const object = value as Record<string, unknown>;
  return { ...object, [head]: setAt(object[head], rest, replacement) };
}

export type EditResult = { ok: true; node: Node } | { ok: false; errors: Map<string, string> };

/**
 * Applies one field change to a node and checks the result with the node schema. Errors are keyed
 * by field path (`serviceTime.p99Ms`), so each can be shown next to its input.
 */
export function editNode(node: Node, path: readonly string[], value: unknown): EditResult {
  const result = NodeSchema.safeParse(setAt(node, path, value));
  if (result.success) return { ok: true, node: result.data };
  return {
    ok: false,
    errors: new Map(result.error.issues.map((issue) => [issue.path.join("."), issue.message])),
  };
}

/** A readable label for a choice stored as an identifier: `least_connections` → "Least connections". */
export function optionLabel(option: string): string {
  const words = option.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
