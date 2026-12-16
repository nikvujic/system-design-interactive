import type { Design, Problem } from "@sdi/schema";
import { useEffect, useRef, useState } from "react";
import type { CheckRequest } from "./check.worker";
import type { CheckOutcome } from "./result";

export type CheckState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "done"; outcome: CheckOutcome };

/**
 * Runs Check solution in its own worker, so the page and the practice run stay responsive while every
 * scenario runs. Starting a new check, or leaving, stops one in progress.
 */
export function useCheck(): {
  state: CheckState;
  start(problem: Problem, design: Design): void;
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
      instance.onmessage = (event: MessageEvent<CheckOutcome>) => {
        setState({ status: "done", outcome: event.data });
        stop();
      };
      instance.postMessage({ problemId: problem.id, design } satisfies CheckRequest);
      worker.current = instance;
      setState({ status: "running" });
    },
    close: () => {
      stop();
      setState({ status: "idle" });
    },
  };
}
