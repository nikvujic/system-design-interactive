import type { Target, TargetMetric } from "@sdi/schema";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon";

/** The targets a Sandbox design can set, as the field shows them and as the target stores them. */
const FIELDS: { metric: TargetMetric; title: string; unit: string; toTarget: number; step: string }[] = [
  { metric: "latencyP99Ms", title: "Latency p99 under", unit: "ms", toTarget: 1, step: "any" },
  { metric: "errorRate", title: "Error rate under", unit: "%", toTarget: 0.01, step: "any" },
  { metric: "monthlyCost", title: "Cost under", unit: "$/mo", toTarget: 1, step: "1" },
];

/**
 * The targets of a Sandbox design, and a check against them, as Check solution does for a problem: a
 * minute of the design's own traffic, three times.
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
  return (
    <div className="section">
      <span className="caption">Targets</span>
      <p className="hint">
        Set what this design must achieve, then check it the way a problem is checked: a minute of its own
        traffic, three times with different random draws.
      </p>
      <TargetFields targets={targets} onChange={onChange} />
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

/**
 * A field for each target. An empty field sets no target. Values apply when a field loses focus, as one
 * change to undo, or with `asTyped` on every key, where nothing is undone and a button waits for them.
 */
export function TargetFields({
  targets,
  onChange,
  asTyped = false,
}: {
  targets: readonly Target[];
  onChange: (targets: Target[]) => void;
  asTyped?: boolean;
}) {
  const [text, setText] = useState(() => fieldText(targets));
  // Targets changed from outside, by undo or another design, show in the fields. The ones this editor just
  // wrote are already there, and replacing the fields then would lose what is being typed next.
  const current = JSON.stringify(targets);
  const written = useRef(current);
  useEffect(() => {
    if (current !== written.current) setText(fieldText(JSON.parse(current) as Target[]));
    written.current = current;
  }, [current]);
  const apply = (text: Record<string, string>, leaving: boolean) => {
    // Targets the editor does not show, such as a job wait in an imported file, are kept as they are.
    const next: Target[] = targets.filter((t) => !FIELDS.some((f) => f.metric === t.metric));
    const rejected: Record<string, string> = {};
    for (const field of FIELDS) {
      const value = Number(text[field.metric]);
      if (!text[field.metric]?.trim()) continue;
      if (Number.isFinite(value) && value > 0)
        next.push({ metric: field.metric, max: value * field.toTarget });
      else rejected[field.metric] = "";
    }
    // A value that sets no target, such as 0, leaves the field empty, so a field never shows a target that is not set.
    if (leaving && Object.keys(rejected).length > 0) setText({ ...text, ...rejected });
    written.current = JSON.stringify(next);
    onChange(next);
  };
  return (
    <>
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
            onChange={(event) => {
              const typed = { ...text, [field.metric]: event.target.value };
              setText(typed);
              if (asTyped) apply(typed, false);
            }}
            onBlur={() => apply(text, true)}
          />
        </label>
      ))}
    </>
  );
}

/** What each field shows for these targets: the value in the field's unit, or nothing. */
function fieldText(targets: readonly Target[]): Record<string, string> {
  return Object.fromEntries(
    FIELDS.map((field) => {
      const target = targets.find((t) => t.metric === field.metric);
      return [field.metric, target ? String(Number((target.max / field.toTarget).toPrecision(6))) : ""];
    }),
  );
}
