import { useState } from "react";
import { type Cart, compareVersions, emptyCart, type ReplicaId, sync, writeOn } from "./version-vectors";

const ITEMS = ["book", "lamp", "mug", "pen", "scarf", "tea", "plant", "socks"];
const REPLICAS: ReplicaId[] = ["A", "B"];

/**
 * A shopping cart on two replicas that add items and sync, keeping concurrent versions side by side
 * (version vectors) or only the latest one (last write wins).
 */
export function VersionVectorWidget() {
  const [cart, setCart] = useState<Cart>(emptyCart);
  const [lastWriteWins, setLastWriteWins] = useState(false);
  const [message, setMessage] = useState("Add items on each replica, then sync them.");

  const add = (replica: ReplicaId) => {
    const item = ITEMS[cart.clock % ITEMS.length]!;
    setCart(writeOn(cart, replica, item));
    setMessage(`Added ${item} on ${replica}.`);
  };
  const send = (from: ReplicaId, to: ReplicaId) => {
    if (cart[from].length === 0) {
      setMessage(`${from} has nothing to send yet.`);
      return;
    }
    const alreadyThere = cart[from].every((a) =>
      cart[to].some((b) => compareVersions(a.vector, b.vector) === "equal"),
    );
    if (alreadyThere) {
      setMessage(`${to} already has ${from}'s version; nothing changed.`);
      return;
    }
    const next = sync(cart, from, to, lastWriteWins);
    const before = new Set(cart[to].flatMap((v) => v.items).concat(cart[from].flatMap((v) => v.items)));
    const after = new Set(next[to].flatMap((v) => v.items));
    const lost = [...before].filter((item) => !after.has(item));
    const concurrent = cart[from].some((a) =>
      cart[to].some((b) => compareVersions(a.vector, b.vector) === "concurrent"),
    );
    setCart(next);
    setMessage(
      cart[to].length === 0
        ? `Synced ${from} → ${to}. ${to} was empty, so it now holds ${from}'s version.`
        : lost.length > 0
          ? `Synced ${from} → ${to}. The versions were concurrent and the later one won: ${lost.join(", ")} lost.`
          : concurrent
            ? `Synced ${from} → ${to}. Neither version had seen the other, so ${to} keeps both; its next write merges them.`
            : `Synced ${from} → ${to}. One version had seen the other, so the older one was dropped.`,
    );
  };

  return (
    <div className="widget">
      <div className="widget-buttons">
        <button type="button" className="btn" onClick={() => add("A")}>
          Add on A
        </button>
        <button type="button" className="btn" onClick={() => add("B")}>
          Add on B
        </button>
        <button type="button" className="btn" onClick={() => send("A", "B")}>
          Sync A → B
        </button>
        <button type="button" className="btn" onClick={() => send("B", "A")}>
          Sync B → A
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            setCart(emptyCart());
            setMessage("Add items on each replica, then sync them.");
          }}
        >
          Start over
        </button>
      </div>
      <label className="widget-check">
        <input
          type="checkbox"
          checked={lastWriteWins}
          onChange={(event) => {
            // Switching rules midway would mix carts built under both, so each choice starts over.
            setLastWriteWins(event.target.checked);
            setCart(emptyCart());
            setMessage(
              event.target.checked
                ? "Last write wins: add items on each replica, then sync them."
                : "Add items on each replica, then sync them.",
            );
          }}
        />
        <span className="caption">Last write wins instead of version vectors</span>
      </label>
      <ol className="lsm-levels">
        {REPLICAS.map((replica) => (
          <li key={replica} className={cart[replica].length > 1 ? "checked" : undefined}>
            <span className="caption">
              Replica {replica}
              {cart[replica].length > 1 ? ` · ${cart[replica].length} concurrent versions` : ""}
            </span>
            {cart[replica].length === 0 && <span className="caption faint">empty cart</span>}
            {cart[replica].map((version) => (
              <span key={version.writtenAt} className="lsm-entries">
                <span className="lsm-entry vv-vector">
                  A{version.vector.A} B{version.vector.B}
                </span>
                {version.items.map((item) => (
                  <span key={item} className="lsm-entry">
                    {item}
                  </span>
                ))}
              </span>
            ))}
          </li>
        ))}
      </ol>
      <p className="widget-verdict" role="status">
        {message}
      </p>
    </div>
  );
}
