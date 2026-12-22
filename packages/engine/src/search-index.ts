import type { Outcome, Server, SimRequest } from "./server";
import { homeOf } from "./sharding";
import type { Simulation } from "./simulation";
import type { Micros } from "./time";

/** One machine's part of a search, or its work on a changed item. */
interface PartRequest extends SimRequest {
  done: (outcome: Outcome) => void;
}

/** The least part of a full search each shard does, however many share the index. */
const LEAST_PART = 0.1;

/** How much of a full search one of `shards` shards does. */
export const partOfSearch = (shards: number) => LEAST_PART + (1 - LEAST_PART) / shards;

/**
 * An index that finds items by their words, on machines of its own. The items are split over the shards,
 * so a search asks every shard and waits for the slowest; copies of a shard take turns, and one that
 * refuses is replaced by the next. A search fails when no copy of some shard takes it.
 *
 * Changes come from a database that has already saved them. Every copy of the changed item's shard works the
 * change in, between searches and never refusing it; until all have, searches can miss it. The time from the
 * save until then is the search lag.
 */
export class SearchIndex {
  /** The machines, `shardMachines[shard][copy]`. */
  private readonly shardMachines: readonly (readonly Server[])[];
  /** Counts searches, so the copies of each shard take turns. */
  private turn = 0;
  private readonly counts = { completed: 0, rejected: 0, changes: 0 };
  /** When each change not searchable yet was saved, in the order they were. */
  private readonly unindexed = new Map<number, Micros>();
  private nextChange = 0;
  private longest: Micros = 0;

  /** `createMachine` makes machine number `index`, which must report finished work to `onDone`. */
  constructor(
    private readonly sim: Simulation,
    shards: number,
    copies: number,
    createMachine: (index: number, onDone: (request: SimRequest, outcome: Outcome) => void) => Server,
  ) {
    this.shardMachines = Array.from({ length: shards }, (_, shard) =>
      Array.from({ length: copies }, (_, copy) =>
        createMachine(shard * copies + copy, (request, outcome) => (request as PartRequest).done(outcome)),
      ),
    );
  }

  /** Answers a search through its `reply`, once every shard has. */
  search(request: SimRequest): void {
    const turn = this.turn++;
    let waitingFor = this.shardMachines.length;
    let answered = false;
    const answer = (outcome: Outcome) => {
      if (answered) return;
      answered = true;
      if (outcome === "ok") this.counts.completed++;
      else this.counts.rejected++;
      request.reply!(outcome);
    };
    this.shardMachines.forEach((copies, shard) => {
      let tried = 0;
      const ask = () => {
        if (tried === copies.length) {
          answer("rejected");
          return;
        }
        const machine = copies[(turn + tried++) % copies.length]!;
        const part: PartRequest = {
          id: request.id,
          createdAt: this.sim.now,
          search: true,
          done: (outcome) => {
            if (outcome === "rejected") ask();
            else if (--waitingFor === 0) answer("ok");
          },
        };
        // A traced search shows the first shard's work, and nothing once it is answered or given up on.
        if (shard === 0 && request.trace) {
          Object.defineProperty(part, "trace", { get: () => (answered ? undefined : request.trace) });
        }
        machine.receive(part);
      };
      ask();
    });
  }

  /** Works in a change to `item` that the database saves now, once it has travelled here. */
  change(item: number, travel: Micros): void {
    const id = this.nextChange++;
    const savedAt = this.sim.now;
    this.unindexed.set(id, savedAt);
    if (travel > 0) this.sim.schedule(travel, () => this.workIn(id, item, savedAt));
    else this.workIn(id, item, savedAt);
  }

  private workIn(id: number, item: number, savedAt: Micros): void {
    const copies = this.shardMachines[homeOf(item, this.shardMachines.length)]!;
    let waitingFor = copies.length;
    for (const machine of copies) {
      const work: PartRequest = {
        id: -1,
        createdAt: this.sim.now,
        write: true,
        background: true,
        done: () => {
          if (--waitingFor > 0) return;
          this.unindexed.delete(id);
          this.counts.changes++;
          this.longest = Math.max(this.longest, this.sim.now - savedAt);
        },
      };
      machine.receive(work);
    }
  }

  /** Searches answered and refused, and changes made searchable, so far. */
  get totals() {
    return { ...this.counts };
  }

  /** Changes saved in the database that searches can still miss. */
  get behind(): number {
    return this.unindexed.size;
  }

  /** How long the oldest change that is not searchable yet has waited; 0 with none. */
  get lag(): Micros {
    const oldest = this.unindexed.values().next();
    return oldest.done ? 0 : this.sim.now - oldest.value;
  }

  /** The longest a change took to become searchable, counting those still waiting. */
  get longestLag(): Micros {
    return Math.max(this.longest, this.lag);
  }

  /** Forgets the longest lag so far, such as at the end of a warm-up. */
  resetLongestLag(): void {
    this.longest = 0;
  }

  get machines(): readonly Server[] {
    return this.shardMachines.flat();
  }

  /** Each shard's copies together: what they did and their share of busy cores. */
  get shardTotals() {
    return this.shardMachines.map((copies) => {
      const stats = copies.map((machine) => machine.stats);
      const sum = (of: (s: (typeof stats)[number]) => number) =>
        stats.reduce((total, machine) => total + of(machine), 0);
      const busyCoreMicros = sum((s) => s.busyCoreMicros);
      const capacityMicros = sum((s) => s.capacityMicros);
      return {
        completed: sum((s) => s.completed),
        rejected: sum((s) => s.rejected),
        busyCoreMicros,
        capacityMicros,
        utilization: capacityMicros > 0 ? busyCoreMicros / capacityMicros : 0,
        averageInFlight: sum((s) => s.averageInFlight),
      };
    });
  }
}
