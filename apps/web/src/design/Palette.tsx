import type { NodeKind } from "./design-store";

const KINDS: { kind: NodeKind; label: string; hint: string }[] = [
  { kind: "clients", label: "Clients", hint: "Users sending requests" },
  { kind: "load_balancer", label: "Load balancer", hint: "Spreads requests over servers" },
  { kind: "server", label: "Server", hint: "Processes requests on its cores" },
  { kind: "database", label: "Database", hint: "Answers queries from servers" },
  { kind: "cache", label: "Cache", hint: "Keeps popular data so servers query the database less" },
];

/** Buttons that add a component to the design. */
export function Palette({ onAdd }: { onAdd: (kind: NodeKind) => void }) {
  return (
    <nav aria-label="Components" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <strong style={{ fontSize: 12, textTransform: "uppercase", color: "#6b7280" }}>Add</strong>
      {KINDS.map(({ kind, label, hint }) => (
        <button
          key={kind}
          type="button"
          title={hint}
          onClick={() => onAdd(kind)}
          style={{ textAlign: "left" }}
        >
          + {label}
        </button>
      ))}
      <p style={{ fontSize: 12, color: "#6b7280", margin: 0 }}>
        Connect: drag from a node's right dot to another node's left dot. Remove: select, then Delete.
      </p>
    </nav>
  );
}

/** What stops the design from running, or nothing when it can run. */
export function Problems({ problems }: { problems: readonly string[] }) {
  if (problems.length === 0) return null;
  return (
    <section role="alert" style={{ fontSize: 12, color: "#991b1b" }}>
      <strong>The design can't run yet:</strong>
      <ul style={{ margin: "4px 0 0", paddingLeft: 16 }}>
        {problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    </section>
  );
}
