// @vitest-environment jsdom
import { type Design, parseDesign } from "@sdi/schema";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckRequest } from "./check.worker";
import { useOwnProblems } from "./own-problems";
import { ProblemMaker } from "./ProblemMaker";
import { ProblemList } from "./ProblemPanel";
import { type CheckOutcome, runCheck } from "./result";
import { SANDBOX, useWorkspaceStore } from "./workspace-store";

/** Stands in for the browser's worker, which jsdom lacks: runs the same check and answers later. */
class CheckWorker {
  onmessage: ((event: { data: CheckOutcome }) => void) | null = null;
  postMessage({ problem, design }: CheckRequest) {
    setTimeout(() => this.onmessage?.({ data: runCheck(problem, design) }));
  }
  terminate() {}
}

/** Users sending 300 requests a second to one server; each core has room for 200. */
function shop(cores: number): Design {
  const parsed = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 300, writeShare: 0 },
      { id: "api", type: "server", cores, queueCapacity: 50, serviceTime: { kind: "constant", ms: 5 } },
    ],
    edges: [{ from: "users", to: "api" }],
  });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.design;
}

beforeEach(() => {
  vi.stubGlobal("Worker", CheckWorker);
  useOwnProblems.setState({ problems: [] });
  useOwnProblems.getState().startOver();
  useWorkspaceStore.setState({ open: SANDBOX, choosing: undefined, solved: [], finished: [] });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value } });

/** Fills in the form for a server with one core to start from, and the solution given. */
function fill(solution: Design) {
  const onClose = vi.fn();
  const maker = (design: Design) => <ProblemMaker design={design} onLoad={() => {}} onClose={onClose} />;
  const { rerender } = render(maker(shop(1)));
  expect(button("Test the problem").disabled).toBe(true);
  fireEvent.click(button("Use the canvas as the starting design"));
  rerender(maker(solution));
  fireEvent.click(button("Use the canvas as the solution"));
  type(/^Title/, "Too small a server");
  type(/^Story/, "Requests are refused.");
  // On the way to a value, "0" sets no target and stays in the field; the field need not lose focus.
  const errors = screen.getByRole("spinbutton", { name: /error rate/i }) as HTMLInputElement;
  fireEvent.change(errors, { target: { value: "0" } });
  expect(errors.value).toBe("0");
  fireEvent.change(errors, { target: { value: "1" } });
  return onClose;
}

describe("making a problem", () => {
  it("adds a tested problem to the list and opens it", async () => {
    const onClose = fill(shop(4));
    fireEvent.click(button("Test the problem"));
    fireEvent.click(await screen.findByRole("button", { name: "Add to Problems and open" }));
    expect(onClose).toHaveBeenCalled();
    const [problem] = useOwnProblems.getState().problems;
    expect(problem).toMatchObject({
      title: "Too small a server",
      targets: [{ metric: "errorRate", max: 0.01 }],
    });
    expect(useWorkspaceStore.getState().open).toBe(problem!.id);

    cleanup();
    render(<ProblemList />);
    expect(button(/^Too small a server/)).toBeTruthy();
    // Editing it fills the form again; a different unfinished problem there takes a second click.
    useOwnProblems.getState().startOver();
    useOwnProblems.getState().setDraft({ title: "Unfinished" });
    fireEvent.click(button("Edit Too small a server"));
    expect(useOwnProblems.getState().draft.title).toBe("Unfinished");
    fireEvent.click(button("Edit Too small a server and lose the unfinished one"));
    expect(useOwnProblems.getState()).toMatchObject({ making: true, draft: { id: problem!.id } });
    expect(useWorkspaceStore.getState().open).toBe(SANDBOX);

    fireEvent.click(button("Remove Too small a server"));
    expect(useOwnProblems.getState().problems).toHaveLength(1);
    fireEvent.click(button("Remove Too small a server for good"));
    expect(useOwnProblems.getState().problems).toHaveLength(0);
  });

  it("does not offer a problem whose solution fails, and asks for a new test after a change", async () => {
    fill(shop(1));
    fireEvent.click(button("Test the problem"));
    expect(await screen.findByText(/Your solution does not pass/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add to Problems and open" })).toBeNull();
    type(/^Title/, "Another title");
    expect(screen.queryByText(/Your solution does not pass/)).toBeNull();
  });
});
