import { describe, expect, it } from "vitest";
import { historyShortcut } from "./History";

const press = (
  key: string,
  modifiers: { ctrl?: boolean; meta?: boolean; shift?: boolean; alt?: boolean } = {},
) => ({
  key,
  ctrlKey: modifiers.ctrl ?? false,
  metaKey: modifiers.meta ?? false,
  shiftKey: modifiers.shift ?? false,
  altKey: modifiers.alt ?? false,
});

describe("historyShortcut", () => {
  it("undoes with Ctrl+Z or Cmd+Z", () => {
    expect(historyShortcut(press("z", { ctrl: true }))).toBe("undo");
    expect(historyShortcut(press("z", { meta: true }))).toBe("undo");
  });

  it("redoes with Ctrl+Shift+Z or Ctrl+Y", () => {
    // With Shift held, browsers report the key as "Z".
    expect(historyShortcut(press("Z", { ctrl: true, shift: true }))).toBe("redo");
    expect(historyShortcut(press("y", { ctrl: true }))).toBe("redo");
  });

  it("ignores other keys", () => {
    expect(historyShortcut(press("z"))).toBeUndefined();
    expect(historyShortcut(press("z", { ctrl: true, alt: true }))).toBeUndefined();
    expect(historyShortcut(press("s", { ctrl: true }))).toBeUndefined();
  });
});
