import type { Target, TargetMetric } from "@sdi/schema";
import { useState } from "react";
import { Icon } from "../ui/Icon";

/** The targets a Sandbox design can set, as the field shows them and as the target stores them. */
const FIELDS: { metric: TargetMetric; title: string; unit: string; toTarget: number; step: string }[] = [
  { metric: "latencyP99Ms", title: "Latency p99 under", unit: "ms", toTarget: 1, step: "any" },
  { metric: "errorRate", title: "Error rate under", unit: "%", toTarget: 0.01, step: "any" },
  { metric: "monthlyCost", title: "Cost under", unit: "$/mo", toTarget: 1, step: "1" },
];

/**
 * The targets of a Sandbox design, and a check against them, as Check solution does for a problem: a
 * minute of the design's own traffic, three times. An empty field sets no target. Values apply when a
 * field loses focus, as one undo step.
 */
export function OwnTargets({
  targets,
  onChange,
  onCheck,
  checking,
  canRun,
}: {
  targets: readonly Target[];
  onChange: (targets: Target[]) => void;
  onCheck: () => void;
  checking: boolean;
  /** Whether the design can run; one that cannot is not checked. */
  canRun: boolean;
}) {
  const shown = (metric: TargetMetric) => {
    const target = targets.find((t) => t.metric === metric);
    const field = FIELDS.find((f) => f.metric === metric)!;
    return target ? String(Number((target.max / field.toTarget).toPrecision(6))) : "";
  };
  const [text, setText] = useState(() => Object.fromEntries(FIELDS.map((f) => [f.metric, shown(f.metric)])));
  const apply = () => {
    // Targets the editor does not show, such as a job wait in an imported file, are kept as they are.
    const next: Target[] = targets.filter((t) => !FIELDS.some((f) => f.metric === t.metric));
    for (const field of FIELDS) {
      const value = Number(text[field.metric]);
      if (text[field.metric]?.trim() && Number.isFinite(value) && value > 0)
        next.push({ metric: field.metric, max: value * field.toTarget });
    }
    onChange(next);
  };
  return (
    <div className="section">
      <span className="caption">Targets</span>
      <p className="hint">
        Set what this design must achieve, then check it the way a problem is checked: a minute of its own
        traffic, three times with different random draws.
      </p>
      {FIELDS.map((field) => (
        <label key={field.metric} className="field">
          <span className="field-label">
            {field.title} <small>({field.unit})</small>
          </span>
          <input
            className="input"
            type="number"
            min={0}
            step={field.step}
            value={text[field.metric] ?? ""}
            placeholder="none"
            onChange={(event) => setText({ ...text, [field.metric]: event.target.value })}
            onBlur={apply}
          />
        </label>
      ))}
      <button
        type="button"
        className="btn"
        style={{ marginTop: 8 }}
        disabled={targets.length === 0 || checking || !canRun}
        onClick={onCheck}
        title={
          targets.length === 0
            ? "Set a target first"
            : !canRun
              ? "The design can't run yet; the canvas lists what to fix"
              : "Run the design against its targets"
        }
      >
        <Icon name="check" small /> {checking ? "Checking…" : "Check against targets"}
      </button>
    </div>
  );
}
