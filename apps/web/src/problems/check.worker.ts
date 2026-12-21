import type { Design, PhasedProblem } from "@sdi/schema";
import { type CheckOutcome, runCheck } from "./result";

/**
 * Page -> worker: check this design against this problem, as it is in its current phase. The page sends
 * the problem itself, so the worker does not load every lesson and problem to find it.
 */
export interface CheckRequest {
  problem: PhasedProblem;
  design: Design;
}

/** The parts of the worker's global scope this file uses. */
interface WorkerScope {
  onmessage: ((event: MessageEvent<CheckRequest>) => void) | null;
  postMessage(message: CheckOutcome): void;
}
// The app's TypeScript settings describe a page (DOM), not a worker, so `self` is typed by hand.
const scope = self as unknown as WorkerScope;

// Every request gets an answer, so the page never waits for one that will not come.
scope.onmessage = (event) => {
  try {
    scope.postMessage(runCheck(event.data.problem, event.data.design));
  } catch (error) {
    scope.postMessage({ kind: "failed", message: error instanceof Error ? error.message : String(error) });
  }
};
