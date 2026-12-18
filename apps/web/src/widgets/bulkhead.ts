/**
 * A shop's app server with a fixed number of threads serves two kinds of request: product pages,
 * which call a recommendations service, and checkouts, which call a payments service. For a while
 * the recommendations service hangs. Which protections keep checkouts working?
 */
export interface Protections {
  /** At most `BULKHEAD_SLOTS` threads may wait on recommendations at once. */
  bulkhead: boolean;
  /** A recommendations call gives up after `TIMEOUT_MS`. */
  timeout: boolean;
  /** A product page whose recommendations failed is shown without them instead of as an error. */
  fallback: boolean;
}

export const THREADS = 10;
export const BULKHEAD_SLOTS = 3;
export const TIMEOUT_MS = 200;
/** Each kind arrives this many times a second, evenly spaced. */
export const PER_SECOND = 20;
export const RUN_MS = 10_000;
export const HANG = { fromMs: 2_000, toMs: 8_000 };
/** How long a healthy call to either service takes. */
const CALL_MS = 50;

export interface Totals {
  ok: number;
  /** Product pages shown without recommendations. */
  degraded: number;
  failed: number;
}

export interface BulkheadRun {
  checkout: Totals;
  product: Totals;
  /** Checkouts that succeeded in each second of the run. */
  checkoutsPerSecond: number[];
}

/**
 * Plays ten seconds of traffic. A request takes a free thread for as long as its call lasts; with
 * no thread free it fails at once. A recommendations call sent during the hang lasts until the
 * hang ends, or until the timeout if there is one.
 */
export function runShop(protections: Protections): BulkheadRun {
  const checkout: Totals = { ok: 0, degraded: 0, failed: 0 };
  const product: Totals = { ok: 0, degraded: 0, failed: 0 };
  const checkoutsPerSecond = new Array<number>(RUN_MS / 1000).fill(0);
  /** When each busy thread is free again, and whether it is waiting on recommendations. */
  let busy: { untilMs: number; recommendations: boolean }[] = [];
  const gap = 1000 / PER_SECOND;

  for (let at = 0; at < RUN_MS; at += gap) {
    busy = busy.filter((thread) => thread.untilMs > at);
    // A product page arrives just before each checkout, so it is first to take a freed thread.
    for (const kind of ["product", "checkout"] as const) {
      if (busy.length >= THREADS) {
        (kind === "checkout" ? checkout : product).failed++;
        continue;
      }
      if (kind === "checkout") {
        busy.push({ untilMs: at + CALL_MS, recommendations: false });
        checkout.ok++;
        checkoutsPerSecond[Math.floor(at / 1000)]!++;
        continue;
      }
      const waiting = busy.filter((thread) => thread.recommendations).length;
      if (protections.bulkhead && waiting >= BULKHEAD_SLOTS) {
        // The bulkhead is full: the page cannot ask for recommendations at all.
        if (protections.fallback) product.degraded++;
        else product.failed++;
        continue;
      }
      const hanging = at >= HANG.fromMs && at < HANG.toMs;
      const answersAt = hanging ? HANG.toMs : at + CALL_MS;
      const givesUpAt = protections.timeout ? at + TIMEOUT_MS : Number.POSITIVE_INFINITY;
      busy.push({ untilMs: Math.min(answersAt, givesUpAt), recommendations: true });
      // A page that waited out the hang still gets its recommendations in the end.
      if (answersAt <= givesUpAt) product.ok++;
      else if (protections.fallback) product.degraded++;
      else product.failed++;
    }
  }
  return { checkout, product, checkoutsPerSecond };
}
