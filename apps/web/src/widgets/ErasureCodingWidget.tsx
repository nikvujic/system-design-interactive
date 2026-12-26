import { useState } from "react";
import { OBJECT_MB, SCHEMES, type SchemeId, type StoredObject, storeObject } from "./erasure-coding";

function verdict({ left, needed, readable }: StoredObject): string {
  const have = `${left} left, ${needed} needed`;
  if (!readable) return `The object cannot be read: ${have}.`;
  return left === needed ? `Readable, but not after one more failure: ${have}.` : `Readable: ${have}.`;
}

/** One object on up to twelve machines, as copies or as pieces with computed spares; the reader stops machines. */
export function ErasureCodingWidget() {
  const [scheme, setScheme] = useState<SchemeId>("copies");
  const [stopped, setStopped] = useState<ReadonlySet<number>>(new Set());
  const object = storeObject(scheme, stopped);
  const toggle = (machine: number) => {
    const next = new Set(stopped);
    if (!next.delete(machine)) next.add(machine);
    setStopped(next);
  };
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">How the object is kept</legend>
        {(Object.keys(SCHEMES) as SchemeId[]).map((id) => (
          <label key={id} className="widget-check">
            <input type="radio" name="scheme" checked={scheme === id} onChange={() => setScheme(id)} />
            <span>{SCHEMES[id].label}</span>
          </label>
        ))}
      </fieldset>
      <p className="hint">Click a machine to stop it or start it again.</p>
      <ol className="piece-machines" aria-label="Machines">
        {object.held.map((piece, i) => {
          const name = `Machine ${i + 1}`;
          const down = stopped.has(i);
          return (
            <li key={name}>
              <button
                type="button"
                className={`piece-machine${piece ? " holds" : ""}${down ? " down" : ""}`}
                aria-pressed={down}
                aria-label={`${name}, ${piece ?? "nothing of this object"}${down ? ", stopped" : ""}`}
                onClick={() => toggle(i)}
              >
                <small>{name}</small>
                <span>{down ? "stopped" : (piece ?? "–")}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="figure-table">
        <table>
          <tbody>
            <tr>
              <th scope="row">Size of the object</th>
              <td className="mono">{OBJECT_MB} MB</td>
            </tr>
            <tr>
              <th scope="row">On each machine</th>
              <td className="mono">{object.pieceMb} MB</td>
            </tr>
            <tr>
              <th scope="row">Stored in all</th>
              <td className="mono">
                {object.storedMb} MB ({object.storedMb / OBJECT_MB}×)
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className={`widget-verdict ${object.readable ? "ok" : "bad"}`} role="status">
        {verdict(object)}
      </p>
    </div>
  );
}
