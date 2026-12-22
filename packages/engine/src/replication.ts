import { Fifo, type Outcome, type Server, type SimRequest } from "./server";
import type { Simulation } from "./simulation";
import type { Micros } from "./time";

/** A write being copied to one replica. It is never refused and does not count as a served query. */
interface ReplicatedWrite extends SimRequest {
  /** Which change of the item this is: the item's version on the primary after the write. */
  version: number;
  applied: boolean;
  /** Called once the replica has applied it. */
  onApplied?: () => void;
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
  /** Reads lost because a replica went down with them inside or was sent them while down. */
  lost: number;
}

/**
 * Replicas of one database: its read replicas, or a copy of it in another place. The primary saves a
 * write, then sends the change to every replica, which applies it like a write query of its own. Until a
 * replica has applied a change, reads of that item on it return the previous data (a stale read). The
 * delay is the replication lag: the change's travel to the replica, and its wait there when the replica
 * is busy.
 *
 * Staleness is tracked per data item with version numbers: the primary counts the writes to each item
 * in `committed`, shared with every replication of it, and each replica remembers the latest version it
 * has applied.
 *
 * Changes are not lost to an outage. While the primary is down (`setPaused`), changes still on their way
 * wait for it, as if they were still in its log; a replica that is down, or loses changes inside it,
 * gets them again once it is back (`deliverHeld`). Either way the replica falls further behind.
 */
export class Replication {
  private readonly replicas: Server[] = [];
  private readonly applied: Int32Array[] = [];
  private readonly pending: Fifo<ReplicatedWrite>[] = [];
  /** Changes waiting for the primary or their replica to be back, per replica. */
  private readonly held: ReplicatedWrite[][] = [];
  private paused = false;
  /** Set once the replica has replaced the primary: changes from the old primary no longer reach it. */
  private replaced = false;
  private lostChanges = 0;
  private next = 0;
  private reads = 0;
  private staleReads = 0;

  /** `travel` is how long a change takes to reach the replicas. */
  constructor(
    private readonly sim: Simulation,
    private readonly committed: Int32Array,
    private readonly travel: Micros = 0,
  ) {}

  get replicaCount(): number {
    return this.replicas.length;
  }

  addReplica(replica: Server): void {
    this.replicas.push(replica);
    this.applied.push(new Int32Array(this.committed.length));
    this.pending.push(new Fifo());
    this.held.push([]);
  }

  /** Sends a read to the next replica in turn. */
  read(request: SimRequest): void {
    const replica = this.replicas[this.next]!;
    this.next = (this.next + 1) % this.replicas.length;
    replica.receive(request);
  }

  /**
   * The primary saved version `version` of `item`: send the change to every replica. `onApplied` is called
   * for each replica that applies it.
   */
  copy(item: number, version: number, onApplied?: () => void): void {
    for (let index = 0; index < this.replicas.length; index++) {
      const change: ReplicatedWrite = {
        id: -1,
        createdAt: this.sim.now,
        item,
        write: true,
        background: true,
        version,
        applied: false,
      };
      if (onApplied) change.onApplied = onApplied;
      // Pending from now, so the lag counts the travel too.
      this.pending[index]!.push(change);
      if (this.travel > 0) this.sim.schedule(this.travel, () => this.deliver(index, change));
      else this.deliver(index, change);
    }
  }

  private deliver(index: number, change: ReplicatedWrite): void {
    if (this.replaced) {
      this.drop(change);
      return;
    }
    const replica = this.replicas[index]!;
    if (this.paused || replica.isDown) this.held[index]!.push(change);
    else replica.receive(change);
  }

  /** While the primary is down, changes on their way wait; once it is back, they go on. */
  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused) this.deliverHeld();
  }

  /**
   * The replica replaces the primary, as a copy that takes over does: changes that have not reached it
   * are dropped, and its reads are no longer counted as out of date. Meant for a single replica.
   */
  replace(): void {
    this.replaced = true;
    this.held.forEach((held, index) => {
      this.held[index] = [];
      for (const change of held) this.drop(change);
    });
  }

  /**
   * Writes lost when the replica replaced the primary: changes that had not reached it, of writes already
   * confirmed to the clients. Writes that waited for this replica had not been confirmed, so they do not count.
   */
  get lostWrites(): number {
    return this.lostChanges;
  }

  private drop(change: ReplicatedWrite): void {
    if (!change.onApplied) this.lostChanges++;
    change.applied = true;
    for (const pending of this.pending) while (pending.peek()?.applied) pending.shift();
  }

  /** Delivers the changes held for every replica that can take them now. */
  deliverHeld(): void {
    if (this.paused) return;
    this.held.forEach((held, index) => {
      if (held.length === 0 || this.replicas[index]!.isDown) return;
      this.held[index] = [];
      for (const change of held) this.replicas[index]!.receive(change);
    });
  }

  /**
   * Called when replica `index` finishes a request. Returns true if it was a replicated change,
   * which goes no further; a change lost to the replica going down is held for when it is back. A read
   * is checked for staleness and returns false.
   */
  finished(index: number, request: SimRequest, outcome: Outcome): boolean {
    if (request.background) {
      const change = request as ReplicatedWrite;
      if (outcome !== "ok") {
        this.deliver(index, change);
        return true;
      }
      const versions = this.applied[index]!;
      // Changes start in order but may finish out of order on several cores.
      versions[change.item!] = Math.max(versions[change.item!]!, change.version);
      change.applied = true;
      change.onApplied?.();
      const pending = this.pending[index]!;
      while (pending.peek()?.applied) pending.shift();
      return true;
    }
    // A search looks through many items, so it is neither a fresh nor a stale read of one.
    if (outcome !== "ok" || this.replaced || request.search) return false;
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
    let lost = 0;
    for (const replica of this.replicas) {
      const stats = replica.stats;
      lost += stats.lost;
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
      lost,
    };
  }
}
