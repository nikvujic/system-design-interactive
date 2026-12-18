import { useEffect, useRef, useState } from "react";

function saveIfChanged({ text, saved, save }: { text: string; saved: string; save: (text: string) => void }) {
  if (text !== saved) save(text);
}

/**
 * Text that is edited in place and saved when the field loses focus, or when it disappears while it
 * still has focus (as when the annotation is deleted or the canvas reloads), so typing is never lost.
 * When the saved text changes from outside, such as by undo, the field shows it unless it is being
 * edited.
 */
export function useSavedText(saved: string, save: (text: string) => void) {
  const [text, setText] = useState(saved);
  const editing = useRef(false);
  const latest = useRef({ text, saved, save });
  latest.current = { text, saved, save };
  useEffect(() => {
    if (!editing.current) setText(saved);
  }, [saved]);
  useEffect(() => () => saveIfChanged(latest.current), []);
  const field = {
    value: text,
    onChange: (event: { target: { value: string } }) => setText(event.target.value),
    onFocus: () => {
      editing.current = true;
    },
    onBlur: () => {
      editing.current = false;
      saveIfChanged(latest.current);
    },
  };
  return field;
}
