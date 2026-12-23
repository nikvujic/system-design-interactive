// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SANDBOX, useWorkspaceStore } from "../problems/workspace-store";
import { useDesignStore } from "./design-store";
import { useHistoryShortcuts } from "./History";
import { TopBar } from "./TopBar";

function Bar() {
  useHistoryShortcuts();
  const design = useDesignStore((state) => state.design);
  return <TopBar design={design} problem={undefined} onLoad={() => {}} />;
}

const nodes = () => useDesignStore.getState().design.nodes.length;

beforeEach(() => useWorkspaceStore.setState({ open: SANDBOX, choosing: undefined }));
afterEach(cleanup);

describe("the top bar while a lesson or problem is being chosen", () => {
  it("offers nothing that changes or saves the design behind the list", () => {
    render(<Bar />);
    for (const name of ["New", "Import", "Export"]) expect(screen.getByRole("button", { name })).toBeTruthy();
    cleanup();
    useWorkspaceStore.setState({ choosing: "problem" });
    render(<Bar />);
    for (const name of ["New", "Import", "Export", "Share", "Undo"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Load example" })).toBeNull();
    expect(screen.getByRole("button", { name: "Glossary" })).toBeTruthy();
  });

  it("does not undo an edit that cannot be seen", () => {
    render(<Bar />);
    const before = nodes();
    useDesignStore.getState().addNode("server");
    useWorkspaceStore.setState({ choosing: "lesson" });
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(nodes()).toBe(before + 1);
    useWorkspaceStore.setState({ choosing: undefined });
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(nodes()).toBe(before);
  });
});
