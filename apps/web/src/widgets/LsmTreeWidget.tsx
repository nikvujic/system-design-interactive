import { useState } from "react";
import { compact, type Entry, emptyLsm, type LsmTree, read, write } from "./lsm";

/** The order keys are written in: some keys again and again, as real workloads do. */
const SEQUENCE = ["d", "a", "g", "c", "a", "f", "b", "d", "h", "a", "e", "c", "a", "g", "b", "d"];
const KEYS = ["a", "b", "c", "d", "e", "f", "g", "h", "z"];
const CAPACITY = 4;

/** Writes the next key in the sequence, with a value one higher than the last write. */
function writeNext(tree: LsmTree): LsmTree {
  return write(tree, SEQUENCE[tree.writes % SEQUENCE.length]!, tree.writes + 1);
}

function Entries({ entries, highlight }: { entries: Entry[]; highlight?: string }) {
  return (
    <span className="lsm-entries">
      {entries.map(([key, value]) => (
        <span key={key} className={key === highlight ? "lsm-entry found" : "lsm-entry"}>
          {key}
          <small>{value}</small>
        </span>
      ))}
    </span>
  );
}

/**
 * An LSM tree to write to, compact and read from: its memory table, its files from newest to oldest,
 * which of them a read had to check, and how many entries have been written to disk per write.
 */
export function LsmTreeWidget() {
  const [tree, setTree] = useState(() => emptyLsm(CAPACITY));
  const [key, setKey] = useState("a");
  const [filters, setFilters] = useState(false);
  const result = read(tree, key, filters);
  const checked = new Set(result.checked);
  const filesChecked = result.checked.length - 1;
  return (
    <div className="widget">
      <div className="widget-buttons">
        <button type="button" className="btn" onClick={() => setTree(writeNext(tree))}>
          Write
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => setTree([0, 1, 2, 3].reduce((t) => writeNext(t), tree))}
        >
          Write 4
        </button>
        <button
          type="button"
          className="btn"
          disabled={tree.files.length < 2}
          onClick={() => setTree(compact(tree))}
        >
          Compact
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setTree(emptyLsm(CAPACITY))}>
          Start over
        </button>
      </div>
      <ol className="lsm-levels">
        <li className={checked.has("memory") ? "checked" : undefined}>
          <span className="caption">
            Memory ({tree.memory.length} of {CAPACITY})
          </span>
          <Entries entries={tree.memory} highlight={result.checked.at(-1) === "memory" ? key : undefined} />
        </li>
        {tree.files.map((file, i) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: files are shown newest first and never reorder.
            key={tree.files.length - i}
            className={checked.has(i) ? "checked" : undefined}
          >
            <span className="caption">
              File {tree.files.length - i}
              {i === 0 ? " · newest" : ""}
            </span>
            <Entries entries={file} highlight={result.checked.at(-1) === i ? key : undefined} />
          </li>
        ))}
      </ol>
      <div className="lsm-read">
        <label className="widget-field">
          <span className="caption">Read key</span>
          <select className="input" value={key} onChange={(event) => setKey(event.target.value)}>
            {KEYS.map((k) => (
              <option key={k} value={k}>
                {k === "z" ? "z (never written)" : k}
              </option>
            ))}
          </select>
        </label>
        <label className="widget-check">
          <input type="checkbox" checked={filters} onChange={(event) => setFilters(event.target.checked)} />
          <span className="caption">Bloom filter per file</span>
        </label>
      </div>
      <p className={`widget-verdict ${filesChecked > 1 ? "bad" : "ok"}`} role="status">
        Reading {key} checked memory and {filesChecked} {filesChecked === 1 ? "file" : "files"}:{" "}
        {result.value === undefined ? "not found." : `${key} = ${result.value}.`}
      </p>
      <p className="hint">
        {tree.writes} writes, {tree.diskWrites} entries written to disk
        {tree.writes > 0 ? ` (${(tree.diskWrites / tree.writes).toFixed(1)} per write)` : ""}. Outlined: what
        the read had to look at.
      </p>
    </div>
  );
}
