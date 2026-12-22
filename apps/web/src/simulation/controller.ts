import { LiveRun } from "@sdi/engine";
import { applyChange, type Design, type RecordedChange } from "@sdi/schema";
import type { FromWorker, ToWorker } from "./protocol";

/**
 * How often the page receives metrics while playing, in wall-clock milliseconds. Once a second
 * keeps numbers readable, and each update changes text on the canvas, which makes the browser
 * repaint the animated connections; updating more often made their animation visibly stutter.
 */
export const METRICS_INTERVAL_MS = 1000;
/**
 * After the user changes something while playing (play, speed, traffic), the next update comes this
 * soon instead, so the change shows quickly. Regular updates then resume at `METRICS_INTERVAL_MS`.
 */
export const QUICK_UPDATE_MS = 250;
/**
 * The longest wall-clock gap one tick catches up on. Browsers slow down timers in background tabs;
 * without a cap, returning to the tab would jump the simulation far ahead in one step.
 */
export const MAX_TICK_GAP_MS = 100;
/**
 * Requests traced per simulated second for each traffic source. Enough to find a slow or failed one in
 * the last few seconds, and few enough that sending them costs nothing noticeable.
 */
export const TRACES_PER_SECOND = 5;

/** A change without its time, as the page asks for it; it takes effect at once. */
type Change = RecordedChange extends infer C ? (C extends unknown ? Omit<C, "at"> : never) : never;

/**
 * Runs a LiveRun in step with the wall clock, and records what is changed during the run so that it can be
 * played again. The worker calls `handle` for every message and
 * `tick` on a timer; everything else, including the clock, is passed in so tests can drive it.
 */
export class SimController {
  private run: LiveRun | undefined;
  /** What the run started from. */
  private design: Design | undefined;
  private seed = 1;
  /** What was changed since, with the design as it is now, and what is down or slowed. */
  private changes: RecordedChange[] = [];
  private current: Design | undefined;
  private down = new Set<string>();
  private slowed = new Map<string, number>();
  /** Whether the design changed before the run began, so that the run must be built from it afresh. */
  private outdated = false;
  /** The changes of a recorded run still to come. */
  private script: RecordedChange[] = [];
  private playing = false;
  private speed = 1;
  private lastTick = 0;
  /** Wall-clock time the next metrics update is due while playing. */
  private nextPost = 0;

  constructor(
    private readonly now: () => number,
    private readonly post: (message: FromWorker) => void,
  ) {}

  handle(message: ToWorker): void {
    try {
      switch (message.type) {
        case "load":
          this.seed = message.seed;
          this.script = [...(message.changes ?? [])];
          this.changes = [];
          this.down.clear();
          this.slowed.clear();
          this.build(message.design);
          this.playing = false;
          this.speed = 1;
          break;
        case "play":
          this.requireRun();
          this.playing = true;
          this.lastTick = this.now();
          break;
        case "pause":
          this.playing = false;
          break;
        case "setSpeed":
          if (!(message.speed > 0 && Number.isFinite(message.speed))) {
            throw new RangeError(`Speed must be a positive number, got ${message.speed}`);
          }
          this.speed = message.speed;
          break;
        case "setRequestsPerSecond":
          this.change({
            type: "traffic",
            node: message.nodeId,
            requestsPerSecond: message.requestsPerSecond,
          });
          break;
        case "setOutage":
          this.change({ type: "outage", node: message.nodeId, down: message.down });
          break;
        case "setSlowerBy":
          this.change({ type: "slowdown", node: message.nodeId, factor: message.factor });
          break;
        case "retune":
          this.change({ type: "settings", nodes: this.changedNodes(message.design) });
          break;
        case "getRecording":
          this.requireRun();
          this.post({
            type: "recording",
            run: { version: 1, design: this.design!, seed: this.seed, changes: this.changes },
          });
          return;
      }
      if (message.type === "load" || message.type === "pause" || !this.playing) {
        // Confirm at once: the page shows the play state from these, and nothing is animating.
        this.postMetrics();
      } else if (message.type === "play") {
        // Confirm at once for the play button, then again soon: no simulated time has passed yet,
        // so the first numbers show no traffic.
        this.postMetrics();
        this.nextPost = this.now() + QUICK_UPDATE_MS;
      } else {
        // Speed or traffic changed while playing: show its effect soon, without posting on every
        // slider movement.
        this.nextPost = Math.min(this.nextPost, this.now() + QUICK_UPDATE_MS);
      }
    } catch (error) {
      this.post({ type: "error", message: error instanceof Error ? error.message : String(error) });
    }
  }

  /** Advances simulated time by the wall-clock time since the last tick, scaled by the speed. */
  tick(): void {
    if (!this.playing || !this.run) return;
    const wall = this.now();
    const gapMs = Math.min(wall - this.lastTick, MAX_TICK_GAP_MS);
    this.lastTick = wall;
    // Simulated time is integer microseconds.
    const step = Math.round(gapMs * 1000 * this.speed);
    if (step > 0) this.advance(step);
    if (wall >= this.nextPost) this.postMetrics();
  }

  /** Advances the run, making each change of a recorded run exactly when it was made. */
  private advance(step: number): void {
    const until = this.requireRun().now + step;
    this.playScript(0);
    // Here rather than on play, as a change can still arrive between play and the first step.
    this.rebuildIfOutdated();
    this.playScript(until);
    const run = this.requireRun();
    if (until > run.now) run.advance(until - run.now);
  }

  /** Makes the recorded changes due by `until`, advancing to the time of each. */
  private playScript(until: number): void {
    const run = this.requireRun();
    for (let next = this.script[0]; next && next.at <= until; next = this.script[0]) {
      this.script.shift();
      if (next.at > run.now) run.advance(next.at - run.now);
      try {
        this.change(next);
      } catch (error) {
        this.post({ type: "error", message: error instanceof Error ? error.message : String(error) });
      }
    }
  }

  private build(design: Design): void {
    this.design = design;
    this.current = design;
    this.outdated = false;
    this.run = new LiveRun(design, { seed: this.seed });
    this.run.setTracesPerSecond(TRACES_PER_SECOND);
  }

  /**
   * Builds the run again if its design changed before it began. Changing a built run instead could draw its
   * random numbers differently from a run of the changed design, and a recording holds only that design.
   */
  private rebuildIfOutdated(): void {
    if (!this.outdated) return;
    this.build(this.current!);
    for (const change of this.changes) this.perform(change);
  }

  /** Makes a change to the run now and records it. One that changes nothing is left out of both. */
  private change(change: Change): void {
    const run = this.requireRun();
    if (this.changesNothing(change)) return;
    this.perform(change);
    if (change.type === "outage") {
      if (change.down) this.down.add(change.node);
      else this.down.delete(change.node);
    } else if (change.type === "slowdown") this.slowed.set(change.node, change.factor);
    else {
      this.current = applyChange(this.current!, { ...change, at: run.now });
      // Before the run begins, this is the design it starts from.
      if (run.now === 0) {
        this.design = this.current;
        this.outdated = true;
        return;
      }
    }
    this.changes.push({ ...change, at: run.now });
  }

  private perform(change: Change): void {
    const run = this.requireRun();
    switch (change.type) {
      case "traffic":
        run.setRequestsPerSecond(change.node, change.requestsPerSecond);
        break;
      case "outage":
        run.setOutage(change.node, change.down);
        break;
      case "slowdown":
        run.setSlowerBy(change.node, change.factor);
        break;
      case "settings":
        if (!run.retune(applyChange(this.current!, { ...change, at: run.now })))
          throw new Error("The design's structure changed; it needs a new run");
        break;
    }
  }

  private changesNothing(change: Change): boolean {
    switch (change.type) {
      case "traffic": {
        const node = this.current!.nodes.find(({ id }) => id === change.node);
        return node?.type === "clients" && node.requestsPerSecond === change.requestsPerSecond;
      }
      case "outage":
        return this.down.has(change.node) === change.down;
      case "slowdown":
        return (this.slowed.get(change.node) ?? 1) === change.factor;
      case "settings":
        return change.nodes.length === 0;
    }
  }

  /** The components of `design` whose settings differ from the run's; where they sit does not count. */
  private changedNodes(design: Design): Design["nodes"] {
    this.requireRun();
    const settings = ({ position: _position, ...node }: Design["nodes"][number]) => JSON.stringify(node);
    const now = new Map(this.current!.nodes.map((node) => [node.id, settings(node)]));
    if (design.nodes.length !== now.size || design.nodes.some(({ id }) => !now.has(id)))
      throw new Error("The design's structure changed; it needs a new run");
    return design.nodes.filter((node) => settings(node) !== now.get(node.id));
  }

  private requireRun(): LiveRun {
    if (!this.run) throw new Error("No design is loaded");
    return this.run;
  }

  private postMetrics(): void {
    if (!this.run) return;
    this.nextPost = this.now() + METRICS_INTERVAL_MS;
    this.post({
      type: "metrics",
      playing: this.playing,
      metrics: this.run.metrics(),
      traces: this.run.drainTraces(),
    });
  }
}
