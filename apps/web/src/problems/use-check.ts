import type { Design, PhasedProblem } from "@sdi/schema";
import { useEffect, useRef, useState } from "react";
import type { CheckRequest } from "./check.worker";
import type { CheckOutcome } from "./result";

export type CheckState =
  | { status: "idle" }
  | { status: "running"; problem: PhasedProblem }
  /** `problem` is the one that was checked, which stays attached to its result. */
  | { status: "done"; problem: PhasedProblem; outcome: CheckOutcome };

/**
 * Starts checking a design against a problem in a worker of its own, so the page stays responsive while
 * every scenario runs. A worker that fails reports the failure as the outcome, so there always is one,
 * unless the check is stopped.
 */
export function startCheck(
  problem: PhasedProblem,
  design: Design,
): { outcome: Promise<CheckOutcome>; stop: () => void } {
  const worker = new Worker(new URL("./check.worker.ts", import.meta.url), { type: "module" });
  const outcome = new Promise<CheckOutcome>((resolve) => {
    worker.onmessage = (event: MessageEvent<CheckOutcome>) => resolve(event.data);
    worker.onerror = (event) => {
      event.preventDefault();
      resolve({ kind: "failed", message: event.message || "The check stopped unexpectedly." });
    };
    worker.onmessageerror = () =>
      resolve({ kind: "failed", message: "The check's result could not be read." });
  });
  void outcome.then(() => worker.terminate());
  worker.postMessage({ problem, design } satisfies CheckRequest);
  return {
    outcome,
    stop: () => {
      // An answer already on its way is not wanted either.
      worker.onmessage = null;
      worker.terminate();
    },
  };
}

/**
 * Runs Check solution in its own worker (see `startCheck`). Starting a new check, closing, or leaving
 * stops one in progress.
 */
export function useCheck(): {
  state: CheckState;
  start(problem: PhasedProblem, design: Design): void;
  close(): void;
} {
  const [state, setState] = useState<CheckState>({ status: "idle" });
  const running = useRef<(() => void) | undefined>(undefined);
  const stop = () => {
    running.current?.();
    running.current = undefined;
  };
  // Leaving stops a check still running; the ref is read at that moment, so no dependencies are needed.
  useEffect(
    () => () => {
      running.current?.();
    },
    [],
  );

  return {
    state,
    start: (problem, design) => {
      stop();
      const check = startCheck(problem, design);
      // A stopped check never has an outcome, so a late one cannot replace a newer check's.
      void check.outcome.then((outcome) => setState({ status: "done", problem, outcome }));
      running.current = check.stop;
      setState({ status: "running", problem });
    },
    close: () => {
      stop();
      setState({ status: "idle" });
    },
  };
}
