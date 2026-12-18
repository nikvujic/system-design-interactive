// @vitest-environment jsdom
import type { Node } from "@sdi/schema";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveStore, LiveStoreContext } from "../canvas/live-store";
import { startingNode } from "./design-store";
import { Inspector } from "./Inspector";

afterEach(cleanup);

const database = startingNode("database", "db");
/** The inspector for a database, as the side panel shows it. */
const inspect = (onChange: (node: Node) => void) =>
  render(
    <LiveStoreContext value={new LiveStore()}>
      <Inspector node={database} fetchesData={false} onChange={onChange} onDelete={() => {}} />
    </LiveStoreContext>,
  );
const maxConnections = () => screen.getByRole("spinbutton", { name: /max connections/i });

describe("Inspector number fields", () => {
  it("applies a typed value when the field loses focus", () => {
    const onChange = vi.fn<(node: Node) => void>();
    inspect(onChange);
    fireEvent.change(maxConnections(), { target: { value: "20" } });
    fireEvent.blur(maxConnections());
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ maxConnections: 20 }));
  });

  it("keeps a typed value when the inspector closes before the field loses focus", () => {
    const onChange = vi.fn<(node: Node) => void>();
    const { unmount } = inspect(onChange);
    fireEvent.change(maxConnections(), { target: { value: "20" } });
    unmount();
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ maxConnections: 20 }));
  });

  it("applies a typed value shortly after typing stops, without leaving the field", () => {
    vi.useFakeTimers();
    try {
      const onChange = vi.fn<(node: Node) => void>();
      inspect(onChange);
      fireEvent.focus(maxConnections());
      fireEvent.change(maxConnections(), { target: { value: "2" } });
      fireEvent.change(maxConnections(), { target: { value: "25" } });
      expect(onChange).not.toHaveBeenCalled();
      vi.advanceTimersByTime(500);
      // Only the value typed last is applied, once.
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ maxConnections: 25 }));
      expect(maxConnections()).toHaveProperty("value", "25");
    } finally {
      vi.useRealTimers();
    }
  });
});
