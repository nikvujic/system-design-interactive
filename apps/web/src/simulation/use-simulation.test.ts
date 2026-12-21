// @vitest-environment jsdom
import type { Design } from "@sdi/schema";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { twoServers } from "../examples";
import type { FromWorker, ToWorker } from "./protocol";
import { useSimulation } from "./use-simulation";

/** Stands in for the browser's worker: records what it is sent, and can answer. */
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((event: { data: FromWorker }) => void) | undefined;
  sent: ToWorker["type"][] = [];
  messages: ToWorker[] = [];
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(message: ToWorker) {
    this.sent.push(message.type);
    this.messages.push(message);
  }
  terminate() {}
}

const started = () => FakeWorker.all.at(-1)!;
/** The design without its second server, so it needs a new run. */
const another: Design = {
  ...twoServers,
  nodes: twoServers.nodes.filter((node) => node.id !== "api-2"),
  edges: twoServers.edges.filter((edge) => edge.to !== "api-2"),
};
const NO_RATES = {};

/** A run that is playing, as its worker reports it. */
function playing() {
  const hook = renderHook(({ design }) => useSimulation(design, NO_RATES), {
    initialProps: { design: twoServers },
  });
  act(() => hook.result.current.play());
  const metrics = { nodes: [], edges: [] } as unknown as Extract<FromWorker, { type: "metrics" }>["metrics"];
  act(() => started().onmessage?.({ data: { type: "metrics", metrics, playing: true, traces: [] } }));
  return hook;
}

beforeEach(() => {
  FakeWorker.all = [];
  vi.stubGlobal("Worker", FakeWorker);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useSimulation when the design is replaced", () => {
  it("plays on with the new design if the run was playing", () => {
    const { rerender } = playing();
    rerender({ design: another });
    expect(FakeWorker.all).toHaveLength(2);
    expect(started().sent).toContain("play");
  });

  it("leaves the new design paused after a pause the old run had no time to answer", () => {
    const { result, rerender } = playing();
    act(() => result.current.pause());
    rerender({ design: another });
    expect(FakeWorker.all).toHaveLength(2);
    expect(started().sent).not.toContain("play");
  });
});

describe("useSimulation's charts when the structure changes", () => {
  const report = (timeSeconds: number) => ({
    data: {
      type: "metrics" as const,
      metrics: {
        timeSeconds,
        windowSeconds: 5,
        requests: { completed: 0, rejected: 0 },
        throughputPerSecond: 0,
        nodes: [],
        edges: [],
      } as unknown as Extract<FromWorker, { type: "metrics" }>["metrics"],
      playing: true,
      traces: [],
    },
  });
  const start = () =>
    renderHook(({ design, loads }) => useSimulation(design, NO_RATES, loads), {
      initialProps: { design: twoServers, loads: 0 },
    });

  it("carry on from the old run after an edit, marking where the design changed", () => {
    const { result, rerender } = start();
    act(() => started().onmessage?.(report(4)));
    rerender({ design: another, loads: 0 });
    act(() => started().onmessage?.(report(1)));
    expect(result.current.history.current().time).toEqual([4, 5]);
    expect(result.current.history.current().changes).toEqual([4]);
  });

  it("carry on through a moment when the design cannot run, as while a component is half connected", () => {
    const hook = renderHook(
      ({ design, loads }: { design: Design | undefined; loads: number }) =>
        useSimulation(design, NO_RATES, loads),
      { initialProps: { design: twoServers as Design | undefined, loads: 0 } },
    );
    act(() => started().onmessage?.(report(4)));
    hook.rerender({ design: undefined, loads: 0 });
    hook.rerender({ design: another, loads: 0 });
    act(() => started().onmessage?.(report(1)));
    expect(hook.result.current.history.current().time).toEqual([4, 5]);
  });

  it("carry on after an edit that follows a loaded design with the same structure", () => {
    const { result, rerender } = start();
    act(() => started().onmessage?.(report(4)));
    rerender({ design: { ...twoServers }, loads: 1 });
    rerender({ design: another, loads: 1 });
    act(() => started().onmessage?.(report(1)));
    expect(result.current.history.current().time).toEqual([4, 5]);
  });

  it("start again for a design that was loaded", () => {
    const { result, rerender } = start();
    act(() => started().onmessage?.(report(4)));
    rerender({ design: another, loads: 1 });
    act(() => started().onmessage?.(report(1)));
    expect(result.current.history.current().time).toEqual([1]);
    expect(result.current.history.current().changes).toEqual([]);
  });
});

describe("useSimulation with a service taken down", () => {
  const payments: Design = {
    ...twoServers,
    nodes: [
      ...twoServers.nodes,
      {
        id: "payments",
        type: "external_service",
        responseTime: { kind: "constant", ms: 50 },
        rateLimitPerSecond: 0,
        failureShare: 0,
        timeoutMs: 0,
        onFailure: "fail_request",
        breakerFailures: 0,
        breakerOpenMs: 5000,
        location: "none",
      },
    ],
    edges: [...twoServers.edges, { from: "api-1", to: "payments" }],
  };
  /** The same services with a structure of its own, so it needs a new run. */
  const changed: Design = { ...payments, edges: [...payments.edges, { from: "api-2", to: "payments" }] };
  const down = (nodeId: string) => ({ type: "setOutage", nodeId, down: true });
  const start = () =>
    renderHook(({ design }) => useSimulation(design, NO_RATES), { initialProps: { design: payments } });

  it("keeps it down in the new run a design change starts", () => {
    const { result, rerender } = start();
    act(() => result.current.setOutage("payments", true));
    expect(started().messages).toContainEqual(down("payments"));
    rerender({ design: changed });
    expect(FakeWorker.all).toHaveLength(2);
    expect(started().messages).toContainEqual(down("payments"));
  });

  it("keeps it down under its new name when it is renamed", () => {
    const { result, rerender } = start();
    act(() => result.current.setOutage("payments", true));
    act(() => result.current.renameOutage("payments", "bank"));
    const named = (id: string) => (id === "payments" ? "bank" : id);
    rerender({
      design: {
        ...payments,
        nodes: payments.nodes.map((node) => ({ ...node, id: named(node.id) })),
        edges: payments.edges.map((edge) => ({ ...edge, to: named(edge.to) })),
      },
    });
    expect(started().messages).toContainEqual(down("bank"));
  });

  it("forgets it when it is brought back, the run restarts, or the service is gone", () => {
    const { result, rerender } = start();
    const expectForgotten = (design: Design) => {
      rerender({ design });
      expect(started().sent).not.toContain("setOutage");
    };
    act(() => result.current.setOutage("payments", true));
    act(() => result.current.endOutages());
    expect(started().messages).toContainEqual({ type: "setOutage", nodeId: "payments", down: false });
    expectForgotten(changed);
    act(() => result.current.setOutage("payments", true));
    act(() => result.current.restart());
    expectForgotten(payments);
    act(() => result.current.setOutage("payments", true));
    expectForgotten(twoServers);
    expectForgotten(payments);
  });
});
