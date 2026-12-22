import { type Consistency, copiesNeeded } from "@sdi/schema";
import type { Outcome, Server, SimRequest } from "./server";
import { homeOf, type ShardTotals } from "./sharding";
import type { Simulation } from "./simulation";

/** One machine's part of a read or write: the read or write of one copy. */
interface CopyRequest extends SimRequest {
  /** What the machine does with its answer, or with refusing it. */
  done: (outcome: Outcome) => void;
  /** Writes only: which change of the item this is. */
  version?: number;
}

export interface StoreSettings {
  readConsistency: Consistency;
  writeConsistency: Consistency;
}

/**
 * The machines of a NoSQL database. Each item is kept on `copies` neighbouring machines, the first picked
 * by the item. A write goes to every copy and is confirmed once enough of them have saved it. A read asks
 * as many copies as it must hear from, a different set each time, and takes the newest answer; a copy that
 * refuses it is replaced by another while there is one.
 *
 * Copies are followed per item with version numbers. A read is out of date (stale) when none of the copies
 * it asked had the latest write confirmed before the read began.
 *
 * Writes meant for a machine that is down are kept for it, and it applies the latest one to each item when
 * it is back, one after another, as work of its own. A write an overloaded machine refuses is not kept: that copy stays behind
 * until the item's next write.
 */
export class ReplicatedStore {
  private readonly machines: Server[] = [];
  /** The version of each item each machine has. */
  private readonly saved: Int32Array[] = [];
  /** For each machine, the items written while it was down, with the version it must catch up to. */
  private readonly missed: Map<number, number>[] = [];
  /** The latest version of each item given to a write, and the latest confirmed to a client. */
  private readonly latest: Int32Array;
  private readonly confirmed: Int32Array;
  /** Counts reads, so each asks a different set of copies than the one before. */
  private turn = 0;
  private readonly counts = { completed: 0, rejected: 0, lost: 0, reads: 0, staleReads: 0 };

  constructor(
    private readonly sim: Simulation,
    private readonly copies: number,
    private readonly items: number,
    private settings: StoreSettings,
  ) {
    this.latest = new Int32Array(items);
    this.confirmed = new Int32Array(items);
  }

  addMachine(machine: Server): void {
    this.machines.push(machine);
    this.saved.push(new Int32Array(this.items));
    this.missed.push(new Map());
  }

  retune(settings: StoreSettings): void {
    this.settings = settings;
  }

  /** The machines that hold `item`, as positions in the list of machines. */
  private holders(item: number): number[] {
    const first = homeOf(item, this.machines.length);
    return Array.from({ length: this.copies }, (_, i) => (first + i) % this.machines.length);
  }

  /** Takes a read or write, and answers it through its `reply`. */
  receive(request: SimRequest): void {
    const { readConsistency, writeConsistency } = this.settings;
    const holders = this.holders(request.item!);
    const up = holders.filter((machine) => !this.machines[machine]!.isDown);
    const needed = copiesNeeded(request.write ? writeConsistency : readConsistency, this.copies);
    // Too few copies are there to answer, so it fails at once and nothing is saved.
    if (up.length < needed) {
      this.counts.lost++;
      request.reply!("rejected");
      return;
    }
    if (request.write) this.write(request, holders, needed);
    else this.read(request, up, needed);
  }

  private write(request: SimRequest, holders: readonly number[], needed: number): void {
    const item = request.item!;
    const version = ++this.latest[item]!;
    let waitingFor = holders.length;
    let savedBy = 0;
    let refused = false;
    const answer = this.answerOnce(request, () => {
      this.confirmed[item] = Math.max(this.confirmed[item]!, version);
    });
    holders.forEach((machine, i) => {
      this.send(machine, request, i === 0, {
        version,
        done: (outcome) => {
          waitingFor--;
          if (outcome === "ok") {
            savedBy++;
            this.save(machine, item, version);
          } else if (this.machines[machine]!.isDown) this.miss(machine, item, version);
          else refused = true;
          if (savedBy === needed) answer("ok");
          else if (savedBy + waitingFor < needed) answer("rejected", refused);
        },
      });
    });
  }

  /** Keeps a write for a machine that is down. A crash drops its work in any order, so the newest is kept. */
  private miss(machine: number, item: number, version: number): void {
    const missed = this.missed[machine]!;
    missed.set(item, Math.max(missed.get(item) ?? 0, version));
  }

  private read(request: SimRequest, up: readonly number[], needed: number): void {
    const item = request.item!;
    const mustSee = this.confirmed[item]!;
    const start = this.turn++ % up.length;
    const order = up.map((_, i) => up[(start + i) % up.length]!);
    let next = 0;
    let answers = 0;
    let newest = 0;
    let refused = false;
    const answer = this.answerOnce(request, () => {
      this.counts.reads++;
      if (newest < mustSee) this.counts.staleReads++;
    });
    const askNext = (traced: boolean) => {
      const machine = order[next++];
      // A machine can refuse at once, so the copies may run out while the first ones are still being asked.
      if (machine === undefined) {
        answer("rejected", refused);
        return;
      }
      this.send(machine, request, traced, {
        done: (outcome) => {
          if (outcome === "ok") {
            newest = Math.max(newest, this.saved[machine]![item]!);
            if (++answers === needed) answer("ok");
            return;
          }
          if (!this.machines[machine]!.isDown) refused = true;
          askNext(traced);
        },
      });
    };
    for (let i = 0; i < needed; i++) askNext(i === 0);
  }

  /** The copy whose work a traced request shows, until it is answered: the first one it was sent to. */
  private readonly traced = new Map<SimRequest, CopyRequest>();

  private send(
    machine: number,
    request: SimRequest,
    traced: boolean,
    part: Pick<CopyRequest, "done" | "version">,
  ): void {
    const copy: CopyRequest = { id: request.id, createdAt: this.sim.now, ...part };
    if (request.write) copy.write = true;
    if (traced && request.trace) {
      // Looked up each time: the trace moves on to the next try when the client gives up on this one.
      Object.defineProperty(copy, "trace", { configurable: true, get: () => request.trace });
      this.traced.set(request, copy);
    }
    this.machines[machine]!.receive(copy);
  }

  /** Called when a machine finishes, refuses or loses something it was sent. */
  finished(request: SimRequest, outcome: Outcome): void {
    (request as CopyRequest).done(outcome);
  }

  /** Answers `request` the first time it is called; copies that finish later change nothing for it. */
  private answerOnce(request: SimRequest, onOk: () => void): (outcome: Outcome, refused?: boolean) => void {
    let answered = false;
    return (outcome, refused = false) => {
      if (answered) return;
      answered = true;
      // The copy may still be working; what it does from here on is no longer part of the request's trip.
      const copy = this.traced.get(request);
      if (copy) {
        delete copy.trace;
        this.traced.delete(request);
      }
      if (outcome === "ok") {
        this.counts.completed++;
        onOk();
      } else if (refused) this.counts.rejected++;
      else this.counts.lost++;
      request.reply!(outcome);
    };
  }

  /** Writes may finish out of order on several cores, so a copy keeps the newest it has seen. */
  private save(machine: number, item: number, version: number): void {
    const saved = this.saved[machine]!;
    saved[item] = Math.max(saved[item]!, version);
  }

  /** Whether the machine that outages take down, the first, is down now. */
  get isDown(): boolean {
    return this.machines[0]!.isDown;
  }

  /** Takes one machine down, or brings it back, when it starts on the writes it missed. */
  setDown(down: boolean): void {
    if (down === this.isDown) return;
    this.machines[0]!.setDown(down);
    if (!down) this.catchUp(0);
  }

  /**
   * The machine applies the writes it missed one after another, so its other cores keep answering; until it
   * has reached an item, reads of it here return the old data.
   */
  private catchUp(machine: number): void {
    const missed = this.missed[machine]!;
    const next = missed.entries().next().value;
    if (!next) return;
    const [item, version] = next;
    const change: CopyRequest = {
      id: -1,
      createdAt: this.sim.now,
      write: true,
      background: true,
      version,
      done: (outcome) => {
        // Down again before applying it: it stays among the missed ones for the next return.
        if (outcome !== "ok") return;
        this.save(machine, item, version);
        missed.delete(item);
        this.catchUp(machine);
      },
    };
    this.machines[machine]!.receive(change);
  }

  /** How many times as long the first machine, the one slow-downs affect, takes now. */
  get slowdown(): number {
    return this.machines[0]!.slowdown;
  }

  setSlowerBy(factor: number): void {
    this.machines[0]!.setSlowerBy(factor);
  }

  get inService(): number {
    return this.machines.reduce((sum, machine) => sum + machine.inService, 0);
  }

  get queueLength(): number {
    return this.machines.reduce((sum, machine) => sum + machine.queueLength, 0);
  }

  /**
   * Reads and writes so far: answered, failed because machines refused their part, failed because too few
   * copies were up, and the reads among those answered with how many were out of date.
   */
  get totals() {
    return { ...this.counts };
  }

  /** What each machine did so far, counting every copy of a read or write it worked on. */
  get machineTotals(): (ShardTotals & { utilization: number; averageInFlight: number })[] {
    return this.machines.map((machine) => {
      const { completed, rejected, busyCoreMicros, capacityMicros, utilization, averageInFlight } =
        machine.stats;
      return { completed, rejected, busyCoreMicros, capacityMicros, utilization, averageInFlight };
    });
  }
}
