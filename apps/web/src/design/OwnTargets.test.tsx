// @vitest-environment jsdom
import type { Design, Target } from "@sdi/schema";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveStore, LiveStoreContext } from "../canvas/live-store";
import { SidePanel } from "./SidePanel";

afterEach(cleanup);

/** The design overview, with a parent that keeps the design's targets as the design store does. */
function Harness({ start, onCheck, outside }: { start: Target[]; onCheck: () => void; outside?: Target[] }) {
  const [targets, setTargets] = useState<Target[]>(start);
  const design = {
    schemaVersion: 2,
    nodes: [],
    edges: [],
    annotations: [],
    links: [],
    targets,
  } as unknown as Design;
  return (
    <LiveStoreContext value={new LiveStore()}>
      <SidePanel
        design={design}
        selected={undefined}
        collapsed={false}
        onCollapse={() => {}}
        onChange={() => {}}
        onDelete={() => {}}
        onDeleteEdge={() => {}}
        onOutage={() => {}}
        ownTargets={{ onChange: setTargets, onCheck, checking: false, canRun: true }}
      />
      {outside && (
        <button type="button" onClick={() => setTargets(outside)}>
          undo
        </button>
      )}
    </LiveStoreContext>
  );
}

const latency = () => screen.getByRole("spinbutton", { name: /latency p99/i }) as HTMLInputElement;
const errors = () => screen.getByRole("spinbutton", { name: /error rate/i }) as HTMLInputElement;

describe("own targets in the design overview", () => {
  it("checks straight after a target is typed, the field's blur and the click landing on the same button", () => {
    const onCheck = vi.fn();
    render(<Harness start={[]} onCheck={onCheck} />);
    const button = screen.getByRole("button", { name: /check against targets/i });
    fireEvent.change(latency(), { target: { value: "200" } });
    latency().focus();
    // A click blurs the field first; the button must still be the one that receives the click.
    fireEvent.blur(latency());
    expect(screen.getByRole("button", { name: /check against targets/i })).toBe(button);
    fireEvent.click(button);
    expect(onCheck).toHaveBeenCalledOnce();
  });

  it("keeps the next field and what is typed in it when moving on from a field", () => {
    render(<Harness start={[]} onCheck={() => {}} />);
    const next = errors();
    fireEvent.change(latency(), { target: { value: "200" } });
    fireEvent.blur(latency());
    expect(errors()).toBe(next);
    fireEvent.change(next, { target: { value: "1" } });
    expect(errors().value).toBe("1");
    expect(latency().value).toBe("200");
  });

  it("shows targets changed from outside, as undo changes them", () => {
    render(<Harness start={[{ metric: "latencyP99Ms", max: 200 }]} onCheck={() => {}} outside={[]} />);
    expect(latency().value).toBe("200");
    fireEvent.click(screen.getByRole("button", { name: "undo" }));
    expect(latency().value).toBe("");
  });

  it("empties a field whose value sets no target", () => {
    render(<Harness start={[{ metric: "latencyP99Ms", max: 200 }]} onCheck={() => {}} />);
    fireEvent.change(latency(), { target: { value: "-5" } });
    fireEvent.blur(latency());
    expect(latency().value).toBe("");
    expect(screen.getByRole("button", { name: /check against targets/i })).toHaveProperty("disabled", true);
  });
});
