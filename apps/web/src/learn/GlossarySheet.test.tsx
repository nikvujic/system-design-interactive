// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GlossarySheet } from "./GlossarySheet";

afterEach(cleanup);

describe("GlossarySheet", () => {
  it("narrows the terms as the search is typed, and closes on Escape", () => {
    const onClose = vi.fn();
    render(<GlossarySheet onClose={onClose} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the glossary" }), {
      target: { value: "token bucket" },
    });
    expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["Token bucket"]);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
