import { useMemo, useState } from "react";
import { assignModulo, assignRing, loadShares, movedShare, ringPoints, sampleKeys } from "./hashing";
import { Stepper } from "./Stepper";

const KEYS = sampleKeys(10_000);
const SIZE = 150;
const RADIUS = 60;
const percent = (share: number) => `${Math.round(share * 100)}%`;

/** A ring position as x, y on the drawing, starting at the top and going clockwise. */
function onRing(position: number, radius: number) {
  const angle = (position / 2 ** 32) * 2 * Math.PI - Math.PI / 2;
  return { x: SIZE / 2 + radius * Math.cos(angle), y: SIZE / 2 + radius * Math.sin(angle) };
}

/**
 * A hash ring with 10,000 keys: each server's positions around it (and where the next server would
 * go), the share of keys each server holds, and how many keys move when a server is added, compared
 * with hash mod N.
 */
export function ConsistentHashingWidget() {
  const [servers, setServers] = useState(4);
  const [virtualNodes, setVirtualNodes] = useState(false);
  const points = virtualNodes ? 100 : 1;
  const { shares, ringMoved, moduloMoved, positions, next } = useMemo(() => {
    const ring = assignRing(KEYS, servers, points);
    return {
      shares: loadShares(ring, servers),
      ringMoved: movedShare(ring, assignRing(KEYS, servers + 1, points)),
      moduloMoved: movedShare(assignModulo(KEYS, servers), assignModulo(KEYS, servers + 1)),
      positions: ringPoints(servers, points),
      next: ringPoints(servers + 1, points).filter((p) => p.server === servers),
    };
  }, [servers, points]);
  const largest = Math.max(...shares);
  return (
    <div className="widget">
      <div className="widget-controls">
        <Stepper label="Servers" value={servers} min={2} max={8} onChange={setServers} />
        <label className="widget-check">
          <input type="checkbox" checked={virtualNodes} onChange={(e) => setVirtualNodes(e.target.checked)} />
          <span className="caption">100 positions per server (virtual nodes)</span>
        </label>
      </div>
      <div className="hash-layout">
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="hash-ring"
          role="img"
          aria-label="Server positions on the hash ring"
        >
          <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} className="hash-circle" />
          {positions.map((p) => {
            const inner = onRing(p.position, RADIUS - 5);
            const outer = onRing(p.position, RADIUS + 5);
            return (
              <line
                key={`${p.server}:${p.position}`}
                x1={inner.x}
                y1={inner.y}
                x2={outer.x}
                y2={outer.y}
                className="hash-point"
              />
            );
          })}
          {next.map((p) => {
            const inner = onRing(p.position, RADIUS - 8);
            const outer = onRing(p.position, RADIUS + 8);
            return (
              <line
                key={`next:${p.position}`}
                x1={inner.x}
                y1={inner.y}
                x2={outer.x}
                y2={outer.y}
                className="hash-point next"
              />
            );
          })}
          <text x={SIZE / 2} y={SIZE / 2 + 3} textAnchor="middle" className="figure-tick">
            10,000 keys
          </text>
        </svg>
        <ol className="hash-shares" aria-label="Share of keys per server">
          {shares.map((share, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: servers are numbered positions that never reorder.
            <li key={i}>
              <span className="caption">S{i + 1}</span>
              <span className="node-bar load">
                <b style={{ width: `${(share / largest) * 100}%` }} />
              </span>
              <span className="figure-readout">{percent(share)}</span>
            </li>
          ))}
        </ol>
      </div>
      <p className="hint">
        The longer marks show where server {servers + 1} would go. Its keys are the ones just before each
        mark.
      </p>
      <p className="widget-verdict ok" role="status">
        Adding server {servers + 1} moves {percent(ringMoved)} of keys on the ring, all to the new server;
        with hash mod N it would move {percent(moduloMoved)}.
      </p>
    </div>
  );
}
