export type ReplicaId = "A" | "B";
/** How many writes each replica had made when a version was written. */
export type Vector = Record<ReplicaId, number>;

/** One version of a shopping cart: its items, its version vector, and when it was written. */
export interface CartVersion {
  items: string[];
  vector: Vector;
  writtenAt: number;
}

/** What each replica holds: one version, or several concurrent ones (siblings). */
export type Cart = Record<ReplicaId, CartVersion[]> & { clock: number };

export const emptyCart = (): Cart => ({ A: [], B: [], clock: 0 });

/** Whether version `a` is the same as, older than, newer than, or concurrent with version `b`. */
export function compareVersions(a: Vector, b: Vector): "equal" | "before" | "after" | "concurrent" {
  const ids: ReplicaId[] = ["A", "B"];
  const less = ids.some((id) => a[id] < b[id]);
  const more = ids.some((id) => a[id] > b[id]);
  return less && more ? "concurrent" : less ? "before" : more ? "after" : "equal";
}

/**
 * A customer adds an item through one replica. The write reads every version the replica holds, so
 * the new version contains all their items and replaces them all: its vector is the highest count
 * seen from each replica, with this replica's own count one higher.
 */
export function writeOn(cart: Cart, replica: ReplicaId, item: string): Cart {
  const seen = cart[replica];
  const items = [...new Set([...seen.flatMap((v) => v.items), item])];
  const vector: Vector = {
    A: Math.max(0, ...seen.map((v) => v.vector.A)),
    B: Math.max(0, ...seen.map((v) => v.vector.B)),
  };
  vector[replica]++;
  const clock = cart.clock + 1;
  return { ...cart, clock, [replica]: [{ items, vector, writtenAt: clock }] };
}

/**
 * Sends `from`'s versions to `to`. A version that another one has seen is dropped; concurrent ones
 * are kept side by side, unless last write wins, which keeps only the one written latest.
 */
export function sync(cart: Cart, from: ReplicaId, to: ReplicaId, lastWriteWins: boolean): Cart {
  const all = [...cart[to], ...cart[from]];
  let kept = all.filter(
    (v, i) =>
      !all.some((other, j) => {
        const order = compareVersions(v.vector, other.vector);
        return order === "before" || (order === "equal" && j < i);
      }),
  );
  if (lastWriteWins && kept.length > 1) kept = [kept.reduce((a, b) => (b.writtenAt > a.writtenAt ? b : a))];
  return { ...cart, [to]: kept };
}
