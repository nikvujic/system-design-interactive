import { useMemo, useState } from "react";
import { buildBloomFilter, falsePositiveShare, lookUp } from "./bloom";
import { Stepper } from "./Stepper";

const MEMBERS = [
  "alice",
  "bob",
  "carol",
  "dan",
  "erin",
  "frank",
  "grace",
  "heidi",
  "ivan",
  "judy",
  "mallory",
  "nina",
  "oscar",
  "peggy",
  "quinn",
  "rupert",
  "sybil",
  "trent",
  "uma",
  "victor",
];
/** Names never added, tried in turn when looking for a false positive. */
const OTHERS = Array.from({ length: 500 }, (_, i) => `guest-${i + 1}`);
const COLUMNS = MEMBERS.length; // one row of bits per "bit per item"
const CELL = 12;
const percent = (share: number) => `${Number((share * 100).toFixed(1))}%`;

/**
 * A Bloom filter holding 20 names: its bits, the bits a looked-up name maps to, and how often names
 * that were never added are reported as possibly present, measured and as the standard estimate (1 − e^(−k/b))^k predicts.
 */
export function BloomFilterWidget() {
  const [bitsPerItem, setBitsPerItem] = useState(4);
  const [hashes, setHashes] = useState(2);
  const [name, setName] = useState("wendy");
  const size = bitsPerItem * MEMBERS.length;
  const filter = useMemo(() => buildBloomFilter(MEMBERS, size, hashes), [size, hashes]);
  const measured = useMemo(() => falsePositiveShare(filter), [filter]);
  const predicted = (1 - Math.exp(-hashes / bitsPerItem)) ** hashes;
  const query = name.trim().toLowerCase();
  const lookup = query ? lookUp(filter, query) : undefined;
  const marked = new Set(lookup?.positions);
  const added = MEMBERS.includes(query);
  const [noneFound, setNoneFound] = useState(false);
  const findFalsePositive = () => {
    const found = OTHERS.find((other) => lookUp(filter, other).present);
    setNoneFound(found === undefined);
    if (found) setName(found);
  };
  return (
    <div className="widget">
      <div className="widget-controls">
        <Stepper
          label="Bits per name"
          value={bitsPerItem}
          min={1}
          max={16}
          onChange={(value) => {
            setBitsPerItem(value);
            setNoneFound(false);
          }}
        />
        <Stepper
          label="Hash functions"
          value={hashes}
          min={1}
          max={8}
          onChange={(value) => {
            setHashes(value);
            setNoneFound(false);
          }}
        />
        <label className="widget-field">
          <span className="caption">Look up</span>
          <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <button type="button" className="btn" onClick={findFalsePositive}>
          Find a false positive
        </button>
      </div>
      <svg
        viewBox={`0 0 ${COLUMNS * CELL} ${bitsPerItem * CELL}`}
        className="bloom-bits"
        role="img"
        aria-label={`${size} bits, ${filter.bits.filter(Boolean).length} of them set`}
      >
        {filter.bits.map((bit, i) => (
          <rect
            // biome-ignore lint/suspicious/noArrayIndexKey: a bit is identified by its position.
            key={i}
            x={(i % COLUMNS) * CELL + 1}
            y={Math.floor(i / COLUMNS) * CELL + 1}
            width={CELL - 2}
            height={CELL - 2}
            className={`bloom-bit${bit ? " set" : ""}${marked.has(i) ? (bit ? " hit" : " miss") : ""}`}
          />
        ))}
      </svg>
      <p className="hint">
        The filter holds 20 names (alice, bob, carol … victor) in {size} bits, {size / 8} bytes. Outlined bits
        are where the looked-up name points.
      </p>
      {noneFound && <p className="hint">None of 500 names tried was a false positive.</p>}
      {lookup && (
        <p className={`widget-verdict ${!lookup.present || added ? "ok" : "bad"}`} role="status">
          {!lookup.present
            ? `“${query}” is definitely not in the set: at least one of its bits is 0.`
            : added
              ? `“${query}” may be in the set: all its bits are set, and it was indeed added.`
              : `“${query}” may be in the set: all its bits are set, but it was never added. A false positive.`}
        </p>
      )}
      <p className="widget-verdict">
        Of 2,000 names never added, {percent(measured)} are reported as possibly present; the standard
        estimate for these settings is {percent(predicted)}.
      </p>
    </div>
  );
}
