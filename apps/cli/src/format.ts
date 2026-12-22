import { formatMonthly, type RunResult, runCost } from "@sdi/engine";
import type { Design, Scenario } from "@sdi/schema";

interface Report {
  file: string;
  design: Design;
  /** The scenario the run followed, if any. */
  scenario?: Scenario;
  run: RunResult;
  seed: number;
  wallMs: number;
}

const integer = (n: number) => Math.round(n).toLocaleString("en-US");
const decimal = (n: number, digits: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const latency = (msValue: number) => `${decimal(msValue, 1)} ms`;

/** What the parts of a database are called: machines in a NoSQL database, shards in the other kind. */
const partOf = (node: { type: string }) => (node.type === "nosql_database" ? "machine" : "shard");

/** Renders a run as a plain-text report for the terminal. */
export function formatResult({ file, design, scenario, run, seed, wallMs }: Report): string {
  const lines: string[] = [];
  lines.push(`Design      ${file} (${design.nodes.length} nodes, ${design.edges.length} connections)`);
  if (scenario) {
    const changes = scenario.events.length;
    const outages = scenario.outages.length;
    const parts = [`${changes} traffic ${changes === 1 ? "change" : "changes"}`];
    if (outages > 0) parts.push(`${outages} ${outages === 1 ? "outage" : "outages"}`);
    lines.push(`Scenario    ${scenario.name} (${parts.join(", ")})`);
  }
  lines.push(
    `Run         ${run.durationSeconds} s simulated, first ${run.warmupSeconds} s excluded as warm-up, ` +
      `seed ${seed}, ${integer(wallMs)} ms wall time`,
  );
  lines.push("");
  lines.push(
    `Requests    ${integer(run.requests.completed)} completed, ${integer(run.requests.rejected)} rejected ` +
      `(error rate ${decimal(run.errorRate * 100, 2)}%)`,
  );
  lines.push(`Throughput  ${decimal(run.throughputPerSecond, 1)} req/s`);
  lines.push(
    run.latency
      ? `Latency     p50 ${latency(run.latency.p50Ms)} · p95 ${latency(run.latency.p95Ms)} · ` +
          `p99 ${latency(run.latency.p99Ms)} · max ${latency(run.latency.maxMs)}`
      : "Latency     no requests completed",
  );
  if (run.nodes.some((node) => node.type === "worker")) {
    const finished = run.jobs.completed + run.jobs.failed;
    lines.push(
      `Jobs        ${integer(finished)} finished, ${integer(run.jobs.failed)} failed ` +
        `(job error rate ${decimal(run.jobErrorRate * 100, 2)}%) · longest wait ${latency(run.longestJobWaitMs)}`,
    );
  }
  lines.push(
    // As a check prices it: server groups at the servers they ran on average, functions at what they ran.
    `Cost        ${formatMonthly(runCost(design, run))} at representative prices (initial estimates)`,
  );
  lines.push("");

  // Only caches and CDNs have a hit rate, so designs without one do not get the column.
  const hasCache = run.nodes.some((node) => node.type === "cache" || node.type === "cdn");
  const percent = (value: number | undefined) => (value === undefined ? "-" : `${Math.round(value * 100)}%`);
  const rows = [
    ["Node", "Type", "Busy", "Completed", "Rejected", ...(hasCache ? ["Hit rate"] : [])],
    ...run.nodes.flatMap((node) => [
      [
        node.id,
        node.type,
        percent(node.utilization),
        node.completed === undefined ? "-" : integer(node.completed),
        node.rejected === undefined ? "-" : integer(node.rejected),
        ...(hasCache ? [percent(node.hitRate)] : []),
      ],
      // A database's read replicas get a row of their own, right below it.
      ...(node.replicas
        ? [
            [
              `${node.id} replicas`,
              `${node.replicas.count} read replica${node.replicas.count === 1 ? "" : "s"}`,
              percent(node.replicas.utilization),
              integer(node.replicas.completed),
              integer(node.replicas.rejected),
              ...(hasCache ? ["-"] : []),
            ],
          ]
        : []),
      // A database in parts (shards, or a NoSQL database's machines) shows its busiest part; each gets a row below.
      ...(node.shards ?? []).map((shard, i) => [
        `${node.id} ${partOf(node)} ${i + 1}`,
        partOf(node),
        percent(shard.utilization),
        integer(shard.completed),
        integer(shard.rejected),
        ...(hasCache ? ["-"] : []),
      ]),
    ]),
  ];
  const widths = rows[0]!.map((_, col) => Math.max(...rows.map((row) => row[col]!.length)));
  for (const row of rows) {
    lines.push(
      row
        .map((cell, col) => (col < 2 ? cell.padEnd(widths[col]!) : cell.padStart(widths[col]!)))
        .join("  ")
        .trimEnd(),
    );
  }
  for (const node of run.nodes) {
    if (node.searchLagMs === undefined) continue;
    lines.push("");
    lines.push(
      `Search lag  ${node.id}: a saved change took up to ${latency(node.searchLagMs)} to show up in searches` +
        (node.changesBehind ? ` (${integer(node.changesBehind)} still waiting at the end)` : ""),
    );
  }
  for (const node of run.nodes) {
    if (node.resultDelayMs === undefined) continue;
    lines.push("");
    lines.push(
      `Windows     ${node.id}: counts came out up to ${decimal(node.resultDelayMs / 1000, 1)} s after their window ended, ` +
        `without the ${decimal((node.lateDroppedShare ?? 0) * 100, 2)}% of events that came too late`,
    );
  }
  for (const node of run.nodes) {
    if (!node.scheduled) continue;
    lines.push("");
    lines.push(
      node.paidCores === undefined
        ? `Schedule    ${node.id}: not in the cost, since the run is shorter than two scheduled starts (see --duration)`
        : `Schedule    ${node.id}: paid for ${decimal(node.paidCores, 2)} cores on average`,
    );
  }
  const stale = run.nodes.filter((node) => node.staleReadShare !== undefined);
  if (stale.length > 0) {
    lines.push("");
    for (const node of stale) {
      lines.push(
        `Stale reads ${node.id}: ${decimal(node.staleReadShare! * 100, 2)}% of ${node.type === "nosql_database" ? "reads" : "replica reads"} returned out-of-date data`,
      );
    }
  }
  const crashed = run.nodes.filter((node) => (node.lost ?? 0) > 0);
  if (crashed.length > 0) {
    lines.push("");
    for (const node of crashed) {
      lines.push(`Lost        ${node.id}: ${integer(node.lost!)} requests lost to a crash`);
    }
  }
  const groups = run.nodes.filter((node) => node.servers !== undefined);
  if (groups.length > 0) {
    lines.push("");
    for (const node of groups) {
      lines.push(
        `Servers     ${node.id}: ${decimal(node.servers!.average, 1)} on average, at most ${node.servers!.most}`,
      );
    }
  }
  if (run.nodes.some((node) => node.optional)) {
    lines.push(
      "",
      `Went without an answer in ${decimal(run.wentWithoutShare * 100, 2)}% of calls that requests can go without`,
    );
  }
  return lines.join("\n");
}
