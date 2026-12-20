// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { twoServers } from "../examples";
import { useWorkspaceStore } from "../problems/workspace-store";
import { useGreeting } from "./Welcome";

beforeEach(() => {
  useWorkspaceStore.setState({ ...useWorkspaceStore.getInitialState(), welcomed: false });
});
afterEach(cleanup);

const shown = (design = twoServers) =>
  renderHook(({ design }) => useGreeting(design), { initialProps: { design } });

describe("useGreeting", () => {
  it("greets over the example, also when it was reloaded as a copy", () => {
    expect(shown().result.current).toBe(true);
    expect(shown(structuredClone(twoServers)).result.current).toBe(true);
  });

  it("stops for good at the first change, even if the example comes back", () => {
    const { result, rerender } = shown();
    rerender({ design: { ...twoServers, nodes: [] } });
    expect(result.current).toBe(false);
    rerender({ design: twoServers });
    expect(result.current).toBe(false);
  });

  it("does not greet someone who comes back to a design of their own", () => {
    expect(shown({ ...twoServers, edges: [] }).result.current).toBe(false);
  });
});
