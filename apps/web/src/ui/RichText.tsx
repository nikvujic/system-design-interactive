import { GLOSSARY, type GlossaryEntry, parseRichText } from "@sdi/content";
import { useId } from "react";
import { usePopover } from "./popover";

/**
 * Content text with its marks shown: `**emphasis**` in bold, and `[[term]]` as a dotted-underlined
 * term whose glossary definition appears on hover or keyboard focus. Paragraphs are separated by a
 * blank line in the source text. With `inline`, the text runs on as phrasing content, for use inside
 * a sentence or another paragraph.
 */
export function RichText({
  text,
  className = "brief-text",
  inline = false,
}: {
  text: string;
  className?: string;
  inline?: boolean;
}) {
  if (inline) return <Marked text={text.replaceAll("\n\n", " ")} />;
  return (
    <>
      {text.split("\n\n").map((paragraph) => (
        <p key={paragraph} className={className}>
          <Marked text={paragraph} />
        </p>
      ))}
    </>
  );
}

/** One paragraph's text with its marks shown. */
function Marked({ text }: { text: string }) {
  return parseRichText(text).map((part, i) =>
    part.kind === "text" ? (
      part.text
    ) : part.kind === "strong" ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed paragraph never reorder.
      <strong key={i}>{part.text}</strong>
    ) : part.strong ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed paragraph never reorder.
      <strong key={i}>
        <Term id={part.id} text={part.text} />
      </strong>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed paragraph never reorder.
      <Term key={i} id={part.id} text={part.text} />
    ),
  );
}

/** One glossary term in running text, with its definition on hover or focus. */
function Term({ id, text }: { id: string; text: string }) {
  const entry = (GLOSSARY as Record<string, GlossaryEntry | undefined>)[id];
  const { anchor, position, open, close } = usePopover<HTMLButtonElement>("below", "start");
  const popoverId = useId();
  if (!entry) return <>{text}</>;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="term"
        aria-describedby={position ? popoverId : undefined}
        onMouseEnter={open}
        onMouseLeave={close}
        onFocus={open}
        onBlur={close}
        onKeyDown={(event) => {
          // Escape closes the popover and goes no further, so the canvas keeps its selection.
          if (event.key === "Escape" && position) {
            event.stopPropagation();
            close();
          }
        }}
      >
        {text}
      </button>
      {position && (
        <span role="tooltip" id={popoverId} className="explain-pop" style={position}>
          <b>{entry.term}</b>
          <span>{entry.definition}</span>
        </span>
      )}
    </>
  );
}
