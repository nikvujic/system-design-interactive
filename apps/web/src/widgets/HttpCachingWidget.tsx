import { useState } from "react";
import { clearEdge, newJourney, open, publish, type Rule, type Visit, wait } from "./http-caching";

const RULES: { id: Rule; label: string; header: string }[] = [
  { id: "keep", label: "Keep it for ten minutes", header: "max-age=600" },
  { id: "ask", label: "Keep it, but ask before every use", header: "no-cache" },
  { id: "edgeOnly", label: "Only the CDN keeps it for ten minutes", header: "max-age=0, s-maxage=600" },
  {
    id: "newName",
    label: "Keep it for a year, with a new name per version",
    header: "max-age=31536000, immutable",
  },
];

/** Who answered a visit and what had to travel, in words. */
function describe({ from, sent }: Visit): string {
  if (from === "browser") return "The browser used its own copy, without a request";
  const who = from === "edge" ? "The CDN" : "The origin";
  return sent ? `${who} sent the file` : `${who} said the browser's copy has not changed (304)`;
}

/**
 * One visitor's browser and a CDN keeping copies of a file. The reader picks the caching rule, opens the page,
 * lets time pass and publishes new versions, and sees who answers and whether the visitor gets an old version.
 */
export function HttpCachingWidget() {
  const [journey, setJourney] = useState(() => newJourney("keep"));
  const { rule, minute, published, visits } = journey;
  const latest = visits.at(-1);
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">What the origin says about copies (Cache-Control)</legend>
        {RULES.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="http-caching-rule"
              checked={rule === option.id}
              onChange={() => setJourney(newJourney(option.id))}
            />
            <span>
              {option.label}
              <small className="txn-note figure-readout">{option.header}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="widget-buttons">
        <button type="button" className="btn" onClick={() => setJourney(open(journey))}>
          Open the page
        </button>
        <button type="button" className="btn" onClick={() => setJourney(publish(journey))}>
          Publish a version
        </button>
        <button type="button" className="btn" onClick={() => setJourney(wait(journey, 5))}>
          Wait 5 minutes
        </button>
        <button
          type="button"
          className="btn"
          disabled={journey.edge === undefined}
          onClick={() => setJourney(clearEdge(journey))}
        >
          Clear the CDN
        </button>
      </div>
      <p className="hint">
        Minute {minute}. Published: version {published}. The browser has{" "}
        {journey.browser ? `version ${journey.browser.version}` : "no copy"}, the CDN{" "}
        {journey.edge ? `version ${journey.edge.version}` : "none"}.
      </p>
      {visits.length > 0 && (
        <ol className="txn-timeline" aria-label="The latest visits">
          {visits.slice(-4).map((visit, i) => {
            const number = Math.max(0, visits.length - 4) + i + 1;
            return (
              <li key={number} className="txn-event">
                <span className="txn-who">{number}</span>
                <span>
                  {describe(visit)}
                  <small className="txn-note">minute {visit.minute}</small>
                </span>
                <span className="figure-readout">version {visit.version}</span>
              </li>
            );
          })}
        </ol>
      )}
      {latest && (
        <p className={`widget-verdict ${latest.old ? "bad" : "ok"}`} role="status">
          {latest.old
            ? "The last visitor saw an old version."
            : latest.from === "browser"
              ? "The last visit showed the current version without any request."
              : "The last visit showed the current version."}
        </p>
      )}
    </div>
  );
}
