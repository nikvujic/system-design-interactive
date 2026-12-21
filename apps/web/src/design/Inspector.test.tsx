// @vitest-environment jsdom
import type { Node } from "@sdi/schema";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveStore, LiveStoreContext } from "../canvas/live-store";
import { startingNode } from "./design-store";
import { Inspector, liveFigures } from "./Inspector";

afterEach(cleanup);

const database = startingNode("database", "db");
/** The inspector for a database, as the side panel shows it. */
const inspect = (onChange: (node: Node, group?: string) => void) =>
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
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ maxConnections: 20 }),
      expect.any(String),
    );
  });

  it("keeps a typed value when the inspector closes before the field loses focus", () => {
    const onChange = vi.fn<(node: Node) => void>();
    const { unmount } = inspect(onChange);
    fireEvent.change(maxConnections(), { target: { value: "20" } });
    unmount();
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ maxConnections: 20 }),
      expect.any(String),
    );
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
      expect(onChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ maxConnections: 25 }),
        expect.any(String),
      );
      expect(maxConnections()).toHaveProperty("value", "25");
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives every value applied during one visit to a field the same edit group", () => {
    vi.useFakeTimers();
    try {
      const onChange = vi.fn<(node: Node, group?: string) => void>();
      inspect(onChange);
      fireEvent.focus(maxConnections());
      fireEvent.change(maxConnections(), { target: { value: "20" } });
      vi.advanceTimersByTime(500);
      fireEvent.change(maxConnections(), { target: { value: "30" } });
      fireEvent.blur(maxConnections());
      const [first, second] = onChange.mock.calls.map(([, group]) => group);
      expect(first).toBeDefined();
      expect(second).toBe(first);
      fireEvent.focus(maxConnections());
      fireEvent.change(maxConnections(), { target: { value: "40" } });
      fireEvent.blur(maxConnections());
      expect(onChange.mock.calls[2]?.[1]).not.toBe(first);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Inspector name", () => {
  const withRename = (onRename?: (name: string) => string | undefined) =>
    render(
      <LiveStoreContext value={new LiveStore()}>
        <Inspector
          node={database}
          fetchesData={false}
          onChange={() => {}}
          onDelete={() => {}}
          onRename={onRename}
        />
      </LiveStoreContext>,
    );

  it("renames on Enter and shows why a name is refused", () => {
    const onRename = vi.fn((name: string) => (name === "taken" ? "Already used" : undefined));
    withRename(onRename);
    const name = screen.getByRole("textbox", { name: "Name" });
    fireEvent.change(name, { target: { value: "orders-db" } });
    fireEvent.keyDown(name, { key: "Enter" });
    expect(onRename).toHaveBeenLastCalledWith("orders-db");
    fireEvent.change(name, { target: { value: "taken" } });
    fireEvent.keyDown(name, { key: "Enter" });
    expect(screen.getByText("Already used")).toBeTruthy();
  });

  it("shows the name as plain text when it is kept", () => {
    withRename(undefined);
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    expect(screen.getByRole("heading", { name: "db" })).toBeTruthy();
  });
});

describe("Inspector choice fields", () => {
  it("names each choice in words and stores the chosen value", () => {
    const onChange = vi.fn<(node: Node) => void>();
    render(
      <LiveStoreContext value={new LiveStore()}>
        <Inspector
          node={startingNode("dns", "dns")}
          fetchesData={false}
          onChange={onChange}
          onDelete={() => {}}
        />
      </LiveStoreContext>,
    );
    const routing = screen.getByRole("combobox", { name: /routing/i });
    expect(screen.getByRole("option", { name: "Nearest region" })).toBeTruthy();
    fireEvent.change(routing, { target: { value: "nearest" } });
    expect(onChange.mock.lastCall?.[0]).toMatchObject({ routing: "nearest" });
  });
});

describe("Inspector outage control", () => {
  const withOutage = (node: Node) =>
    render(
      <LiveStoreContext value={new LiveStore()}>
        <Inspector
          node={node}
          fetchesData={false}
          onChange={() => {}}
          onDelete={() => {}}
          onOutage={() => {}}
        />
      </LiveStoreContext>,
    );

  it("can take a database down", () => {
    withOutage(database);
    expect(screen.getByRole("button", { name: "Take it down" })).toBeDefined();
  });

  it("is not offered for a database split into shards", () => {
    withOutage({ ...database, shards: 2 } as Node);
    expect(screen.queryByRole("button", { name: "Take it down" })).toBeNull();
  });
});

describe("Inspector live figures", () => {
  it("shows a function's instances, cold starts and throttled requests", () => {
    const fn = startingNode("function", "fn");
    const figures = new Map(
      liveFigures(
        fn,
        {
          id: "fn",
          type: "function",
          instancesBusy: 3,
          instancesWarm: 12,
          completedPerSecond: 140,
          coldStartsPerSecond: 2,
          rejectedPerSecond: 0,
        },
        false,
      ),
    );
    expect(figures.get("Instances")).toBe("3 busy · 12 warm");
    expect(figures.get("Cold starts")).toBe("2/s");
    expect(figures.get("Throttled")).toBe("0/s");
  });

  it("shows a stream's unread events in all and per partition", () => {
    const stream = startingNode("stream", "events");
    const figures = new Map(
      liveFigures(
        stream,
        {
          id: "events",
          type: "stream",
          completedPerSecond: 300,
          queueLength: 1200,
          partitionLag: [1200, 0, 0, 0],
          oldestJobAgeMs: 4000,
        },
        false,
      ),
    );
    expect(figures.get("Unread")).toBe("1,200");
    expect(figures.get("Partition 1")).toBe("1,200 unread");
    expect(figures.get("Partition 4")).toBe("0 unread");
  });
});
