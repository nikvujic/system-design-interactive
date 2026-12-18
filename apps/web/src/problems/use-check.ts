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
 * Runs Check solution in its own worker, so the page and the practice run stay responsive while every
 * scenario runs. Starting a new check, closing, or leaving stops one in progress. A worker that fails
 * reports the failure as the outcome, so the button never stays stuck on "Checking…".
 */
export function useCheck(): {
  state: CheckState;
  start(problem: PhasedProblem, design: Design): void;
  close(): void;
} {
  const [state, setState] = useState<CheckState>({ status: "idle" });
  const worker = useRef<Worker | undefined>(undefined);
  const stop = () => {
    worker.current?.terminate();
    worker.current = undefined;
  };
  // Leaving stops a check still running; the ref is read at that moment, so no dependencies are needed.
  useEffect(
    () => () => {
      worker.current?.terminate();
    },
    [],
  );

  return {
    state,
    start: (problem, design) => {
      stop();
      const instance = new Worker(new URL("./check.worker.ts", import.meta.url), { type: "module" });
      const finish = (outcome: CheckOutcome) => {
        setState({ status: "done", problem, outcome });
        stop();
      };
      instance.onmessage = (event: MessageEvent<CheckOutcome>) => finish(event.data);
      instance.onerror = (event) => {
        event.preventDefault();
        finish({ kind: "failed", message: event.message || "The check stopped unexpectedly." });
      };
      instance.onmessageerror = () =>
        finish({ kind: "failed", message: "The check's result could not be read." });
      instance.postMessage({
        problemId: problem.id,
        phase: problem.phaseIndex,
        design,
      } satisfies CheckRequest);
      worker.current = instance;
      setState({ status: "running", problem });
    },
    close: () => {
      stop();
      setState({ status: "idle" });
    },
  };
}
