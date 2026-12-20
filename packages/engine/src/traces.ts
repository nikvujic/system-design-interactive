import type { RandomStream } from "./random";
import type { Outcome, SimRequest } from "./server";
import type { Micros } from "./time";

/** One node's part in a traced request: when the request arrived, worked there and left. */
export interface TraceSpan {
  node: string;
  /** How deep in the calls: 0 for nodes on the way from the clients, 1 for a node they call, and so on. */
  depth: number;
  arrivedAt: Micros;
  /** When it got a core, and when the core was done with it. Only nodes with cores have these. */
  startedAt?: Micros;
  processedAt?: Micros;
  /** When it left: answered, refused, or with the try or the trace ended. Equal to `arrivedAt` for nodes that pass requests on at once. */
  leftAt: Micros;
  /** Set on the span where the try ended in a refusal or a crash. */
  refused?: boolean;
}

/** A sampled request's whole trip, from the moment its client sent it to its outcome. */
export interface Trace {
  id: number;
  /** The clients node that sent it. */
  clients: string;
  sentAt: Micros;
  /** When the client had its outcome. */
  endedAt: Micros;
  /** Network and gateway time, which adds to the latency but takes no place in the system's timeline. */
  travel: Micros;
  /** What the client saw: `timedOut` when it gave up waiting, `failed` when the request was refused. */
  outcome: "ok" | "failed" | "timedOut";
  /** Times the client sent it, retries included; each retry starts after the earlier try's spans. */
  tries: number;
  spans: TraceSpan[];
}

/** Nodes that hand a request on at once, so they show as a moment rather than a stay. */
const PASS_THROUGH = new Set(["load_balancer", "api_gateway", "cdn", "dns"]);

/** Builds one request's trace while it travels; nodes report to it through the request's `trace` field. */
export class TraceRecorder {
  private readonly spans: TraceSpan[] = [];
  /** Visits not left yet, innermost last: a node, and the nodes it is waiting for. */
  private readonly open: TraceSpan[] = [];
  private tries = 1;
  private done = false;

  constructor(
    readonly id: number,
    private readonly clients: string,
    private readonly sentAt: Micros,
  ) {}

  /** The request arrived at a node of the given type. */
  arrive(node: string, type: string, at: Micros): void {
    if (this.done) return;
    const span: TraceSpan = { node, depth: this.depth(), arrivedAt: at, leftAt: at };
    this.spans.push(span);
    if (!PASS_THROUGH.has(type)) this.open.push(span);
  }

  /** The node it is at got a core for it. */
  start(at: Micros): void {
    const span = this.open.at(-1);
    if (!this.done && span) span.startedAt = at;
  }

  /** The node it is at finished processing it. */
  processed(at: Micros): void {
    const span = this.open.at(-1);
    if (!this.done && span) span.processedAt = at;
  }

  /** The node it called answered, or refused it. */
  answered(outcome: Outcome, at: Micros): void {
    if (this.done) return;
    const span = this.open.pop();
    if (!span) return;
    span.leftAt = at;
    if (outcome === "rejected") span.refused = true;
  }

  /** The try ended at `node`, answered or refused there; every visit still open ends with it. */
  end(node: string, outcome: Outcome, at: Micros): void {
    if (this.done) return;
    if (outcome === "rejected") {
      // The latest visit to it, open or not: a load balancer with no server in rotation is never open.
      for (let i = this.spans.length - 1; i >= 0; i--) {
        if (this.spans[i]!.node !== node) continue;
        this.spans[i]!.refused = true;
        break;
      }
    }
    this.closeAll(at);
  }

  /** The try failed and the client will send it again, after a wait. */
  retry(at: Micros): void {
    if (this.done) return;
    this.closeAll(at);
    this.tries++;
  }

  /** The client has the outcome; nothing reported after this changes the trace. */
  finish(request: SimRequest, outcome: Outcome, at: Micros): Trace {
    this.closeAll(at);
    this.done = true;
    return {
      id: this.id,
      clients: this.clients,
      sentAt: this.sentAt,
      endedAt: at,
      travel: request.travel ?? 0,
      outcome: outcome === "ok" ? "ok" : request.timedOut ? "timedOut" : "failed",
      tries: this.tries,
      spans: this.spans,
    };
  }

  private depth(): number {
    // Nodes on the way in are siblings; a node called while another waits is one level deeper.
    const waiting = this.open.at(-1);
    return waiting?.processedAt !== undefined ? waiting.depth + 1 : (waiting?.depth ?? 0);
  }

  private closeAll(at: Micros): void {
    for (const span of this.open) span.leftAt = at;
    this.open.length = 0;
  }
}

/** Finished traces kept between two drains at most. Beyond this, new ones are dropped. */
const MAX_BUFFERED_TRACES = 500;

/**
 * Picks which requests are traced and collects their traces. Like particles, it draws from its own
 * random stream, so tracing never changes the simulation's results, and each traffic source is
 * sampled on its own.
 */
export class TraceSampler {
  private perSecond = 0;
  private finished: Trace[] = [];

  constructor(private readonly rng: RandomStream) {}

  /** Traced requests per simulated second for each traffic source; 0 turns tracing off. */
  get tracesPerSecond(): number {
    return this.perSecond;
  }

  set tracesPerSecond(value: number) {
    if (!(value >= 0 && Number.isFinite(value))) {
      throw new RangeError(`tracesPerSecond must be zero or a positive number, got ${value}`);
    }
    this.perSecond = value;
  }

  /** Decides whether a new request from `clients`, sending `sourceRate` a second, is traced. */
  sample(request: SimRequest, clients: string, sourceRate: number): void {
    if (this.perSecond === 0 || sourceRate <= 0) return;
    if (this.rng.next() < this.perSecond / sourceRate) {
      request.trace = new TraceRecorder(request.id, clients, request.createdAt);
    }
  }

  /** A traced request has its outcome. */
  collect(request: SimRequest, outcome: Outcome, at: Micros): void {
    const trace = request.trace?.finish(request, outcome, at);
    if (trace && this.finished.length < MAX_BUFFERED_TRACES) this.finished.push(trace);
  }

  /** Returns the traces finished since the last drain, oldest first, and forgets them. */
  drain(): Trace[] {
    const traces = this.finished;
    this.finished = [];
    return traces;
  }
}
