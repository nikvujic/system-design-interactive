// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Explain } from "./Explain";

afterEach(cleanup);

describe("Explain", () => {
  it("closes on Escape without the key reaching the editor's shortcuts", () => {
    const shortcut = vi.fn();
    window.addEventListener("keydown", shortcut);
    try {
      render(<Explain metric="errorRate" />);
      const button = screen.getByRole("button", { name: /error rate/i });
      fireEvent.focus(button);
      expect(screen.getByRole("tooltip")).toBeTruthy();
      fireEvent.keyDown(button, { key: "Escape" });
      expect(screen.queryByRole("tooltip")).toBeNull();
      expect(shortcut).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", shortcut);
    }
  });
});
