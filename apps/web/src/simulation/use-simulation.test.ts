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
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(message: ToWorker) {
    this.sent.push(message.type);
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
  act(() => started().onmessage?.({ data: { type: "metrics", metrics, playing: true } }));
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
