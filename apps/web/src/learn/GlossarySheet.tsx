import { useEffect, useState } from "react";
import { Icon } from "../ui/Icon";
import { searchGlossary } from "./glossary-search";

/**
 * Every glossary term in one place, with a search box: the same definitions that appear when pointing
 * at a marked term in lesson and problem text.
 */
export function GlossarySheet({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const entries = searchGlossary(query);
  useEffect(() => {
    // While the sheet is open, keys must not reach the editor behind it; Escape closes it.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);
  return (
    <div className="scrim">
      <section className="sheet" role="dialog" aria-modal="true" aria-labelledby="glossary-title">
        <header className="sheet-head">
          <div className="sheet-meta">
            <h2 id="glossary-title" className="brief-title">
              Glossary
            </h2>
            <span className="spacer" />
            <button type="button" className="icon-btn" aria-label="Close the glossary" onClick={onClose}>
              <Icon name="x" small />
            </button>
          </div>
          <input
            className="input"
            type="search"
            placeholder="Search terms and definitions"
            aria-label="Search the glossary"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            // biome-ignore lint/a11y/noAutofocus: the sheet opens for searching, so the box takes focus.
            autoFocus
          />
        </header>
        <div className="sheet-body">
          {entries.length === 0 ? (
            <p className="hint">No term matches “{query}”.</p>
          ) : (
            <dl className="glossary-list">
              {entries.map((entry) => (
                <div key={entry.term}>
                  <dt>{entry.term}</dt>
                  <dd>{entry.definition}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <footer className="sheet-foot">
          <span className="caption">
            {entries.length} term{entries.length === 1 ? "" : "s"}
          </span>
        </footer>
      </section>
    </div>
  );
}
