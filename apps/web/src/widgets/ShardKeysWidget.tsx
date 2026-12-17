import { useMemo, useState } from "react";
import { Stepper } from "./Stepper";
import { SHARD_KEYS, type ShardKeyChoice, shardLoad } from "./shard-keys";

const WIDTH = 260;
const HEIGHT = 90;
/** A share as a percentage with at most one decimal: 12.5%, 30%. */
const percent = (share: number) => `${Number((share * 100).toFixed(1))}%`;

/**
 * Traffic per shard for a chosen shard key: one column per shard, a line at the fair share, and how
 * the busiest shard compares, next to the busiest single key value.
 */
export function ShardKeysWidget() {
  const [choice, setChoice] = useState<ShardKeyChoice>("user");
  const [shards, setShards] = useState(8);
  const load = useMemo(() => shardLoad(choice, shards), [choice, shards]);
  const fair = 1 / shards;
  const top = Math.max(load.hottest, fair) * 1.1;
  const column = WIDTH / shards;
  const y = (share: number) => HEIGHT - (share / top) * HEIGHT;
  const key = SHARD_KEYS[choice];
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">Shard key</legend>
        {(Object.keys(SHARD_KEYS) as ShardKeyChoice[]).map((option) => (
          <label key={option} className="widget-check">
            <input
              type="radio"
              name="shard-key"
              checked={choice === option}
              onChange={() => setChoice(option)}
            />
            <span>{SHARD_KEYS[option].label}</span>
          </label>
        ))}
      </fieldset>
      <Stepper label="Shards" value={shards} min={2} max={32} onChange={setShards} />
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT + 4}`}
        className="figure-plot"
        role="img"
        aria-label="Share of traffic per shard"
      >
        {load.shards
          .map((share, i) => ({ share, name: `Shard ${i + 1}`, x: i * column }))
          .map(({ share, name, x }) => (
            <rect
              key={name}
              x={x + 1}
              width={Math.max(1, column - 2)}
              y={y(share)}
              height={HEIGHT - y(share)}
              className={share === load.hottest ? "shard-col hot" : "shard-col"}
            >
              <title>{`${name}: ${percent(share)}`}</title>
            </rect>
          ))}
        <line x1={0} x2={WIDTH} y1={y(fair)} y2={y(fair)} className="shard-fair" />
      </svg>
      <p className="hint">The dashed line is a fair share: {percent(fair)} each.</p>
      <p className={load.hottest > fair * 1.5 ? "widget-verdict bad" : "widget-verdict ok"} role="status">
        The busiest shard gets {percent(load.hottest)} of the traffic, {(load.hottest / fair).toFixed(1)}× its
        fair share. The single busiest {key.valueName} alone is {percent(load.topValue)}.
      </p>
    </div>
  );
}
