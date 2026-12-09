/**
 * Upgrades saved designs from older format versions, so files and browser data saved by earlier
 * versions of the app keep loading. Each step turns version n into version n + 1 and keeps what the
 * design meant: an upgraded design simulates the same way as before.
 *
 * Migrations run on untrusted input before validation, so they only rearrange what they recognize
 * and leave everything else for the schema to check.
 */

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Rewrites every node of a design, leaving anything that is not a node list as it is. */
function mapNodes(design: Json, change: (node: Json) => Json): Json {
  const nodes = design.nodes;
  if (!Array.isArray(nodes)) return design;
  return { ...design, nodes: nodes.map((node) => (isObject(node) ? change(node) : node)) };
}

/** `MIGRATIONS[n]` upgrades a version n design to version n + 1. */
const MIGRATIONS: Record<number, (design: Json) => Json> = {
  /**
   * Version 2 separates reads from writes. A database's `queryTime` becomes `readTime`, with the
   * same `writeTime`, and clients send no writes, which is what version 1 simulated.
   */
  1: (design) =>
    mapNodes(design, (node) => {
      if (node.type === "database" && "queryTime" in node) {
        const { queryTime, ...rest } = node;
        return { ...rest, readTime: queryTime, writeTime: queryTime };
      }
      if (node.type === "clients" && !("writeShare" in node)) return { ...node, writeShare: 0 };
      return node;
    }),
};

/**
 * Upgrades a design of an older version to `targetVersion`. Anything else (the current version, an
 * unknown or future version, or input that is not a design) is returned unchanged for the schema
 * to accept or explain.
 */
export function migrateDesign(input: unknown, targetVersion: number): unknown {
  if (!isObject(input)) return input;
  let design = input;
  let version = design.schemaVersion;
  while (typeof version === "number" && version < targetVersion && MIGRATIONS[version]) {
    design = { ...MIGRATIONS[version]!(design), schemaVersion: version + 1 };
    version = design.schemaVersion;
  }
  return design;
}
