export type CallOutcome = "ok" | "timedOut" | "failedFast" | "trialOk" | "trialFailed";

export interface BreakerSettings {
  /** Failures in a row that open the breaker. */
  failuresToOpen: number;
  /** How long it stays open before letting one trial call through. */
  openMs: number;
}

export interface OutageRun {
  calls: { atMs: number; outcome: CallOutcome }[];
  /** Spans of time the breaker spent open, for drawing. */
  openSpans: { fromMs: number; toMs: number }[];
  /** Calls that reached the dependency while it was hanging. */
  sentDuringOutage: number;
  /** Total time callers spent waiting for calls that timed out, in seconds. */
  waitedSeconds: number;
}

/** A healthy dependency answers this fast. */
const ANSWER_MS = 20;

/**
 * Calls at a steady rate to a dependency that hangs (answers nothing) during the outage, so each call
 * sent then fails when its timeout runs out. With a breaker, enough failures in a row open it: calls
 * then fail at once, and after `openMs` one trial call is let through, closing the breaker if it
 * succeeds and opening it again if not.
 */
export function callThroughOutage(setup: {
  callsPerSecond: number;
  seconds: number;
  outage: { fromMs: number; toMs: number };
  timeoutMs: number;
  breaker: BreakerSettings | undefined;
}): OutageRun {
  const { outage, timeoutMs, breaker } = setup;
  const hanging = (atMs: number) => atMs >= outage.fromMs && atMs < outage.toMs;
  const gap = 1000 / setup.callsPerSecond;
  const calls: OutageRun["calls"] = [];
  const openSpans: OutageRun["openSpans"] = [];
  // An object, so the state changed inside the helpers below is not narrowed away at each use.
  const breakerState: { now: "closed" | "open" | "halfOpen" } = { now: "closed" };
  let openUntil = 0;
  let trialInFlight = false;
  let failuresInARow = 0;
  /** Calls sent and not yet finished: when they finish, whether they failed, and whether it was the trial. */
  let pending: { doneMs: number; failed: boolean; trial: boolean; index: number }[] = [];

  const open = (atMs: number) => {
    breakerState.now = "open";
    openUntil = atMs + (breaker?.openMs ?? 0);
    openSpans.push({ fromMs: atMs, toMs: openUntil });
  };
  const finish = (upToMs: number) => {
    const done = pending.filter((p) => p.doneMs <= upToMs).sort((a, b) => a.doneMs - b.doneMs);
    pending = pending.filter((p) => p.doneMs > upToMs);
    for (const call of done) {
      if (!breaker) continue;
      if (call.trial) {
        trialInFlight = false;
        calls[call.index]!.outcome = call.failed ? "trialFailed" : "trialOk";
        if (call.failed) open(call.doneMs);
        else {
          breakerState.now = "closed";
          failuresInARow = 0;
        }
      } else if (breakerState.now === "closed") {
        failuresInARow = call.failed ? failuresInARow + 1 : 0;
        if (failuresInARow >= breaker.failuresToOpen) open(call.doneMs);
      }
    }
  };

  const total = setup.callsPerSecond * setup.seconds;
  for (let i = 0; i < total; i++) {
    const atMs = i * gap;
    finish(atMs);
    if (breakerState.now === "open" && atMs >= openUntil) breakerState.now = "halfOpen";
    const send = (trial: boolean) => {
      const failed = hanging(atMs);
      calls.push({ atMs, outcome: failed ? "timedOut" : "ok" });
      pending.push({
        doneMs: atMs + (failed ? timeoutMs : ANSWER_MS),
        failed,
        trial,
        index: calls.length - 1,
      });
    };
    if (breakerState.now === "closed") send(false);
    else if (breakerState.now === "halfOpen" && !trialInFlight) {
      trialInFlight = true;
      send(true);
    } else calls.push({ atMs, outcome: "failedFast" });
  }

  const sent = calls.filter((c) => c.outcome !== "failedFast");
  return {
    calls,
    openSpans,
    sentDuringOutage: sent.filter((c) => hanging(c.atMs)).length,
    waitedSeconds:
      (calls.filter((c) => c.outcome === "timedOut" || c.outcome === "trialFailed").length * timeoutMs) /
      1000,
  };
}
