import { PROBLEMS } from "@sdi/content";
import { type Design, problemPhase } from "@sdi/schema";
import { type CheckOutcome, runCheck } from "./result";

/** Page -> worker: check this design against this problem. */
export interface CheckRequest {
  problemId: string;
  /** The phase the problem is in; 0 for the first. */
  phase: number;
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
  const problem = PROBLEMS.find((p) => p.id === event.data.problemId);
  if (!problem) {
    scope.postMessage({ kind: "failed", message: `There is no problem "${event.data.problemId}".` });
    return;
  }
  try {
    scope.postMessage(runCheck(problemPhase(problem, event.data.phase), event.data.design));
  } catch (error) {
    scope.postMessage({ kind: "failed", message: error instanceof Error ? error.message : String(error) });
  }
};
