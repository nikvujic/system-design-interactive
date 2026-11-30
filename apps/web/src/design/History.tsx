import { useEffect } from "react";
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
function isTyping(target: EventTarget | null): boolean {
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
      if (!action || isTyping(event.target)) return;
      event.preventDefault();
      useDesignStore.getState()[action]();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

/** Undo and Redo buttons, disabled when there is nothing to undo or redo. */
export function HistoryButtons() {
  const canUndo = useDesignStore((state) => state.past.length > 0);
  const canRedo = useDesignStore((state) => state.future.length > 0);
  const { undo, redo } = useDesignStore.getState();
  return (
    <section aria-label="History" style={{ display: "flex", gap: 8 }}>
      <button type="button" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" style={{ flex: 1 }}>
        Undo
      </button>
      <button
        type="button"
        onClick={redo}
        disabled={!canRedo}
        title="Redo (Ctrl+Shift+Z)"
        style={{ flex: 1 }}
      >
        Redo
      </button>
    </section>
  );
}
