import { Icon } from "../ui/Icon";
import type { Match } from "./lesson-search";

/** How many matches from the other list are shown; a narrower search finds the rest. */
const SHOWN = 5;

/**
 * Below one list's search results, what the same words find in the other list: problems under lessons and
 * lessons under problems. Only titles and topics count, as a passing mention would crowd the results.
 */
export function OtherMatches<T extends { id: string; title: string }>({
  heading,
  icon,
  matches,
  onOpen,
}: {
  heading: string;
  icon: "book" | "play";
  matches: readonly Match<T>[];
  onOpen: (id: string) => void;
}) {
  const shown = matches.filter(({ found }) => found !== "text").slice(0, SHOWN);
  if (shown.length === 0) return null;
  return (
    <section className="section related" aria-label={heading}>
      <span className="caption">{heading}</span>
      {shown.map(({ item }) => (
        <button key={item.id} type="button" className="link-button learn" onClick={() => onOpen(item.id)}>
          <Icon name={icon} small /> {item.title}
        </button>
      ))}
    </section>
  );
}
