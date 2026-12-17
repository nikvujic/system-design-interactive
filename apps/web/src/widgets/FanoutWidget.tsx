import { useState } from "react";
import { type FanoutStrategy, FEED_APP, fanoutCost } from "./fanout";

const STRATEGIES: { id: FanoutStrategy; label: string }[] = [
  { id: "push", label: "Fan out on write: copy each post into every follower's feed" },
  { id: "pull", label: "Fan out on read: gather posts from everyone followed on each load" },
  { id: "hybrid", label: "Hybrid: push ordinary posts, pull celebrities' posts on read" },
];

const VERDICT: Record<FanoutStrategy, string> = {
  push: "Feeds load with one read, but every post becomes 200 writes, and one celebrity post becomes 5 million.",
  pull: "Posting is one write, but every feed load reads 200 accounts and merges their posts: the most frequent operation became the most expensive.",
  hybrid:
    "Ordinary posts are pushed, so loads stay cheap; the few celebrities are merged in at read time, so their posts cost one write.",
};

/** A number in a short form: 231, 46k, 5M. */
function short(value: number): string {
  if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(1))}M`;
  if (value >= 10_000) return `${Math.round(value / 1000)}k`;
  return Math.round(value).toLocaleString("en-US");
}

/**
 * The work a news feed does per second under each strategy, for a stated app size, as bars on a
 * logarithmic scale (each step is ten times more), so 1 and 5 million fit on one chart.
 */
export function FanoutWidget() {
  const [strategy, setStrategy] = useState<FanoutStrategy>("push");
  const cost = fanoutCost(strategy);
  const rows = [
    { label: "Feed writes per second", value: cost.writesPerSecond },
    { label: "Feed reads per second", value: cost.readsPerSecond },
    { label: "Writes for one celebrity post", value: cost.celebrityPostWrites },
  ];
  // The scale runs from 1 to 10 million, 7 steps of ten.
  const max = 7;
  return (
    <div className="widget">
      <p className="hint">
        {short(FEED_APP.users)} users, each following {FEED_APP.followsPerUser} accounts, posting{" "}
        {FEED_APP.postsPerUserPerDay} times and loading their feed {FEED_APP.feedLoadsPerUserPerDay} times a
        day: about {short(cost.postsPerSecond)} posts and {short(cost.feedLoadsPerSecond)} feed loads a
        second.
      </p>
      <fieldset className="widget-choices">
        <legend className="caption">Strategy</legend>
        {STRATEGIES.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="fanout"
              checked={strategy === option.id}
              onChange={() => setStrategy(option.id)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <ol className="hash-shares fanout-rows">
        {rows.map((row) => (
          <li key={row.label}>
            <span className="caption">{row.label}</span>
            <span className="node-bar load">
              <b style={{ width: `${Math.max(2, (Math.log10(Math.max(1, row.value)) / max) * 100)}%` }} />
            </span>
            <span className="figure-readout">{short(row.value)}</span>
          </li>
        ))}
      </ol>
      <p className="hint">Bars use a logarithmic scale: each seventh of the width is ten times more work.</p>
      <p className="widget-verdict ok" role="status">
        {VERDICT[strategy]}
      </p>
    </div>
  );
}
