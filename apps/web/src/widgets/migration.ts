/**
 * Renaming a database column, `name` to `display_name`, while the app keeps serving traffic. During a
 * rolling deploy, old and new versions of the app run side by side, so every step has to work for
 * every version running at that moment.
 */
export type Column = "name" | "display_name";

/** What one version of the app reads and writes. */
interface AppVersion {
  reads: Column;
  writes: Column[];
}

export const VERSIONS: Record<string, AppVersion> = {
  v1: { reads: "name", writes: ["name"] },
  v2: { reads: "name", writes: ["name", "display_name"] },
  v3: { reads: "display_name", writes: ["name", "display_name"] },
  v4: { reads: "display_name", writes: ["display_name"] },
};
export type Version = keyof typeof VERSIONS;

export type Plan = "renameInPlace" | "expandContract" | "earlyBackfill" | "noBackfill";

type Action =
  | { kind: "rename" }
  | { kind: "add" }
  | { kind: "drop" }
  | { kind: "backfill" }
  | { kind: "deploy"; version: Version };

const PLANS: Record<Plan, Action[]> = {
  renameInPlace: [{ kind: "rename" }, { kind: "deploy", version: "v4" }],
  expandContract: [
    { kind: "add" },
    { kind: "deploy", version: "v2" },
    { kind: "backfill" },
    { kind: "deploy", version: "v3" },
    { kind: "deploy", version: "v4" },
    { kind: "drop" },
  ],
  earlyBackfill: [
    { kind: "add" },
    { kind: "backfill" },
    { kind: "deploy", version: "v2" },
    { kind: "deploy", version: "v3" },
    { kind: "deploy", version: "v4" },
    { kind: "drop" },
  ],
  noBackfill: [
    { kind: "add" },
    { kind: "deploy", version: "v2" },
    { kind: "deploy", version: "v3" },
    { kind: "deploy", version: "v4" },
    { kind: "drop" },
  ],
};

export interface MigrationStep {
  action: string;
  columns: Column[];
  running: Version[];
  /** What goes wrong for users while the system is in this state; empty when nothing does. */
  problems: string[];
}

/**
 * The states the system passes through under a plan, from the start (v1 on the old column). A
 * deploy shows two states: halfway, with old and new versions running, and finished.
 */
export function playMigration(plan: Plan): MigrationStep[] {
  const columns = new Set<Column>(["name"]);
  let running: Version[] = ["v1"];
  // Whether some rows lack a value in each column: true for a column added empty, until a backfill
  // fills it while every running version writes it too.
  const missing: Record<Column, boolean> = { name: false, display_name: false };
  const steps: MigrationStep[] = [];
  const works = (version: Version) => {
    const app = VERSIONS[version]!;
    return [app.reads, ...app.writes].every((column) => columns.has(column));
  };

  const record = (action: string) => {
    // Rows saved now by a version that skips a column leave that column without their value. A
    // version that uses a column the table lacks fails, so it saves nothing.
    for (const version of running.filter(works)) {
      for (const column of columns) if (!VERSIONS[version]!.writes.includes(column)) missing[column] = true;
    }
    steps.push({ action, columns: [...columns], running: [...running], problems: problemsNow() });
  };
  const problemsNow = (): string[] => {
    const problems: string[] = [];
    for (const version of running) {
      const app = VERSIONS[version]!;
      const absent = [app.reads, ...app.writes].filter((column) => !columns.has(column));
      if (absent.length > 0) {
        problems.push(`${version} fails: it uses ${absent[0]}, which is not in the table.`);
      } else if (missing[app.reads]) {
        problems.push(
          `${version} shows blank or old names for some users: ${app.reads} lacks their latest value.`,
        );
      }
    }
    return problems;
  };

  record("Start: every server runs v1, which uses name");
  for (const action of PLANS[plan]) {
    switch (action.kind) {
      case "rename":
        columns.delete("name");
        columns.add("display_name");
        record("Rename name to display_name in one schema change");
        break;
      case "add":
        columns.add("display_name");
        missing.display_name = true;
        record("Add an empty display_name column next to name");
        break;
      case "drop":
        columns.delete("name");
        record("Drop the old name column");
        break;
      case "backfill":
        missing.display_name = false;
        record("Backfill: copy name into display_name for every existing row");
        break;
      case "deploy":
        running = [...running, action.version];
        record(`Rolling deploy of ${action.version}: half the servers updated`);
        running = [action.version];
        record(`${action.version} on every server`);
        break;
    }
  }
  return steps;
}

/** Whether users saw errors or wrong data at any point. */
export function hadProblems(steps: readonly MigrationStep[]): boolean {
  return steps.some((step) => step.problems.length > 0);
}

export const DESCRIBE: Record<Version, string> = {
  v1: "reads and writes name",
  v2: "reads name, writes both",
  v3: "reads display_name, writes both",
  v4: "reads and writes display_name",
};
