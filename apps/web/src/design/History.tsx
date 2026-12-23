import { useEffect } from "react";
import { useWorkspaceStore } from "../problems/workspace-store";
import { useDesignStore } from "./design-store";

type KeyPress = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

/**
 * Which history action a key press asks for: Ctrl+Z (Cmd+Z on macOS) undoes, Ctrl+Shift+Z and
 * Ctrl+Y redo.
 */
export function historyShortcut(press: KeyPress): "undo" | "redo" | undefined {
  if (!(press.ctrlKey || press.metaKey) || press.altKey) return undefined;
  const key = press.key.toLowerCase();
  if (key === "z") return press.shiftKey ? "redo" : "undo";
  if (key === "y" && !press.shiftKey) return "redo";
  return undefined;
}

/** Whether the key press goes to a text field, which has its own undo for what is typed. */
export function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

/** Undo and redo design edits with the keyboard, anywhere on the page except in text fields. */
export function useHistoryShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = historyShortcut(event);
      // While a list is open, the design behind it stays as it is.
      if (!action || isTyping(event.target) || useWorkspaceStore.getState().choosing) return;
      event.preventDefault();
      useDesignStore.getState()[action]();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
