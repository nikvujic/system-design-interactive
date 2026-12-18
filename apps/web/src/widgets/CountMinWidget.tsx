import { useState } from "react";
import { PLAYS, SONGS, sketch } from "./count-min";

const WIDTHS = [20, 100, 500, 1000];
const DEPTHS = [1, 2, 4];

/** A count-min sketch over a stream of plays: its estimates for the real top songs, and its size. */
export function CountMinWidget() {
  const [width, setWidth] = useState(100);
  const [depth, setDepth] = useState(1);
  const result = sketch(width, depth);
  const choice = (label: string, values: number[], value: number, set: (v: number) => void) => (
    <div className="geo-places">
      <span className="caption">{label}</span>
      {values.map((v) => (
        <button key={v} type="button" className="btn" aria-pressed={value === v} onClick={() => set(v)}>
          {v.toLocaleString("en-US")}
        </button>
      ))}
    </div>
  );
  return (
    <div className="widget">
      {choice("Counters per row", WIDTHS, width, setWidth)}
      {choice("Rows", DEPTHS, depth, setDepth)}
      <div className="figure-table">
        <table>
          <thead>
            <tr>
              <th>Real top songs</th>
              <th>Plays</th>
              <th>Estimate</th>
            </tr>
          </thead>
          <tbody>
            {result.top.map((row) => (
              <tr key={row.song}>
                <td>{row.song}</td>
                <td className="mono">{row.plays.toLocaleString("en-US")}</td>
                <td className="mono">
                  {row.estimate.toLocaleString("en-US")}
                  {row.estimate > row.plays && (
                    <span className="faint">
                      {" "}
                      +{Math.round(((row.estimate - row.plays) / row.plays) * 100)}%
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={`widget-verdict ${result.sameTop ? "ok" : "bad"}`} role="status">
        {result.sameTop
          ? "The sketch's top 5 are the real top 5, in order."
          : "The sketch's top 5 are not the real top 5: shared counters push other songs up."}
      </p>
      <p className="hint">
        {result.counters.toLocaleString("en-US")} counters for {PLAYS.toLocaleString("en-US")} plays of{" "}
        {SONGS.toLocaleString("en-US")} songs; exact counting needs one per song.
      </p>
    </div>
  );
}
