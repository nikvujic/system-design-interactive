import { Fifo, type Server, type SimRequest } from "./server";
import type { Simulation } from "./simulation";
import type { Micros } from "./time";

/** A write being copied to one replica. It is never refused and does not count as a served query. */
interface ReplicatedWrite extends SimRequest {
  /** Which change of the item this is: the item's version on the primary after the write. */
  version: number;
  applied: boolean;
}

/** Running totals of all replicas of one database together. */
export interface ReplicaTotals {
  completed: number;
  rejected: number;
  busyCoreMicros: number;
  capacityMicros: number;
  /** Reads answered by replicas, and how many of them returned data older than the primary's. */
  reads: number;
  staleReads: number;
}

/**
 * Read replicas of one database, kept up to date by asynchronous replication: the primary answers a
 * write as soon as it has saved it, then sends the change to every replica, which applies it like a
 * write query of its own. Until a replica has applied a change, reads of that item on it return the
 * previous data (a stale read). The delay is the replication lag; it grows when replicas are busy.
 *
 * Staleness is tracked per data item with version numbers: the primary counts the writes to each
 * item, and each replica remembers the latest version it has applied.
 */
export class Replication {
  private readonly replicas: Server[] = [];
  private readonly applied: Int32Array[] = [];
  private readonly pending: Fifo<ReplicatedWrite>[] = [];
  private readonly committed: Int32Array;
  private next = 0;
  private reads = 0;
  private staleReads = 0;

  constructor(
    private readonly sim: Simulation,
    private readonly itemCount: number,
  ) {
    this.committed = new Int32Array(itemCount);
  }

  get replicaCount(): number {
    return this.replicas.length;
  }

  addReplica(replica: Server): void {
    this.replicas.push(replica);
    this.applied.push(new Int32Array(this.itemCount));
    this.pending.push(new Fifo());
  }

  /** Sends a read to the next replica in turn. */
  read(request: SimRequest): void {
    const replica = this.replicas[this.next]!;
    this.next = (this.next + 1) % this.replicas.length;
    replica.receive(request);
  }

  /** The primary saved a write of `item`: send the change to every replica. */
  commit(item: number): void {
    const version = ++this.committed[item]!;
    this.replicas.forEach((replica, index) => {
      const change: ReplicatedWrite = {
        id: -1,
        createdAt: this.sim.now,
        item,
        write: true,
        background: true,
        version,
        applied: false,
      };
      this.pending[index]!.push(change);
      replica.receive(change);
    });
  }

  /**
   * Called when replica `index` finishes a request. Returns true if it was a replicated change,
   * which goes no further; a read is checked for staleness and returns false.
   */
  finished(index: number, request: SimRequest): boolean {
    if (request.background) {
      const change = request as ReplicatedWrite;
      const versions = this.applied[index]!;
      // Changes start in order but may finish out of order on several cores.
      versions[change.item!] = Math.max(versions[change.item!]!, change.version);
      change.applied = true;
      const pending = this.pending[index]!;
      while (pending.peek()?.applied) pending.shift();
      return true;
    }
    this.reads++;
    if (this.applied[index]![request.item!]! < this.committed[request.item!]!) this.staleReads++;
    return false;
  }

  /** Right now: how long ago the oldest change not yet applied on some replica was saved, or 0. */
  get lag(): Micros {
    let oldest = this.sim.now;
    for (const pending of this.pending) {
      const first = pending.peek();
      if (first && first.createdAt < oldest) oldest = first.createdAt;
    }
    return this.sim.now - oldest;
  }

  get totals(): ReplicaTotals {
    let completed = 0;
    let rejected = 0;
    let busyCoreMicros = 0;
    let capacityMicros = 0;
    for (const replica of this.replicas) {
      const stats = replica.stats;
      completed += stats.completed;
      rejected += stats.rejected;
      busyCoreMicros += stats.busyCoreMicros;
      capacityMicros += stats.capacityMicros;
    }
    return {
      completed,
      rejected,
      busyCoreMicros,
      capacityMicros,
      reads: this.reads,
      staleReads: this.staleReads,
    };
  }
}
