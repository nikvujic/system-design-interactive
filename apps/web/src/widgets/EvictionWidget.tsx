import { useState } from "react";
import { type EvictionPolicy, hits, PLACES, playReads, type ReadPattern } from "./eviction";

const PATTERNS: { id: ReadPattern; label: string }[] = [
  { id: "favorite", label: "One favorite" },
  { id: "scan", label: "A job reads everything once" },
  { id: "moving", label: "Interest moves on" },
];
const POLICIES: { id: EvictionPolicy; label: string }[] = [
  { id: "oldest", label: "Oldest first" },
  { id: "leastRecent", label: "Least recently used" },
  { id: "leastFrequent", label: "Least frequently used" },
];

/** Twelve reads through a cache with three places, under a choice of rules for what a full cache drops. */
export function EvictionWidget() {
  const [pattern, setPattern] = useState<ReadPattern>("favorite");
  const [policy, setPolicy] = useState<EvictionPolicy>("oldest");
  const reads = playReads(pattern, policy);
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">What is read</legend>
        {PATTERNS.map(({ id, label }) => (
          <label key={id} className="widget-check">
            <input
              type="radio"
              name="eviction-reads"
              checked={pattern === id}
              onChange={() => setPattern(id)}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="widget-choices">
        <legend className="caption">What a full cache drops</legend>
        {POLICIES.map(({ id, label }) => (
          <label key={id} className="widget-check">
            <input
              type="radio"
              name="eviction-policy"
              checked={policy === id}
              onChange={() => setPolicy(id)}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <div className="figure-table">
        <table>
          <thead>
            <tr>
              <th scope="col">Read</th>
              <th scope="col">In the cache?</th>
              <th scope="col">Dropped</th>
              <th scope="col">Cache afterwards</th>
            </tr>
          </thead>
          <tbody>
            {reads.map((read, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a read is its place in the sequence
              <tr key={i}>
                <th scope="row">{read.item}</th>
                <td className={read.hit ? "ok" : undefined}>{read.hit ? "hit" : "miss"}</td>
                <td className="mono">{read.dropped ?? ""}</td>
                <td className="mono">{read.held.join(" ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="widget-verdict" role="status">
        {hits(reads)} of {reads.length} reads were hits.
      </p>
      <p className="hint">Room for {PLACES} items. The cache starts empty and stores what it had to fetch.</p>
    </div>
  );
}
