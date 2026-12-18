import { useState } from "react";
import { edit, type Op, SCENARIOS } from "./collab";

/** An edit in words, such as `inserts "s" at 3`. */
const describe = (op: Op) =>
  op.kind === "insert"
    ? `types "${op.text}" at position ${op.at}`
    : `deletes ${op.length} characters at position ${op.at}`;

/**
 * Two people editing the same text at once: each applies the other's edit as sent, or transformed for
 * their own edit, and the two copies are compared.
 */
export function CollabWidget() {
  const [id, setId] = useState(SCENARIOS[0]!.id);
  const [transformed, setTransformed] = useState(false);
  const scenario = SCENARIOS.find((s) => s.id === id)!;
  const outcome = edit(scenario, transformed);
  return (
    <div className="widget">
      <div className="geo-places">
        <span className="caption">At the same moment</span>
        {SCENARIOS.map((s) => (
          <button
            key={s.id}
            type="button"
            className="btn"
            aria-pressed={id === s.id}
            onClick={() => setId(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <p className="hint">
        Both start from <span className="mono">"{scenario.start}"</span>. Ana {describe(scenario.ana)}; Ben{" "}
        {describe(scenario.ben)}.
      </p>
      <label className="widget-check">
        <input
          type="checkbox"
          checked={transformed}
          onChange={(event) => setTransformed(event.target.checked)}
        />
        <span>Transform the other's edit for the edit already applied</span>
      </label>
      <div className="figure-table">
        <table>
          <tbody>
            <tr>
              <th scope="row">Ana's copy</th>
              <td className="mono">"{outcome.ana}"</td>
            </tr>
            <tr>
              <th scope="row">Ben's copy</th>
              <td className="mono">"{outcome.ben}"</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className={`widget-verdict ${outcome.converged ? "ok" : "bad"}`} role="status">
        {outcome.converged
          ? "Both copies are the same."
          : "The copies differ, and nothing will bring them back together."}
      </p>
    </div>
  );
}
