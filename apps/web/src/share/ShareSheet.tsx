import type { Design, SharedRun } from "@sdi/schema";
import { useEffect, useId, useState } from "react";
import { Icon } from "../ui/Icon";
import { momentsOf } from "./moments";
import { embedCode, shareLink } from "./share-link";

/** Links longer than this are cut by some chat and mail apps. */
const LONG_LINK = 2_000;

/**
 * A link to the design on the canvas, or to the run so far with everything changed during it, and the HTML
 * to show either inside another page. Nothing is uploaded: the link holds it all.
 */
export function ShareSheet({
  design,
  recording,
  onClose,
}: {
  /** The design as it is now, with the clients' current traffic. */
  design: Design;
  /** The current run so far, with the canvas's layout; absent when nothing has run. */
  recording: SharedRun | undefined;
  onClose: () => void;
}) {
  const moments = recording ? momentsOf(recording) : [];
  const [withRun, setWithRun] = useState(moments.length > 0);
  const [link, setLink] = useState("");
  useEffect(() => {
    const run: SharedRun =
      withRun && recording ? recording : { version: 1, design, seed: recording?.seed ?? 1, changes: [] };
    let current = true;
    void shareLink(run, location.href).then((made) => {
      if (current) setLink(made);
    });
    return () => {
      current = false;
    };
  }, [withRun, recording, design]);
  useEffect(() => {
    // As in the other sheets: keys must not reach the editor behind it, and Escape closes it.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  return (
    <div className="scrim">
      <section className="sheet" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <header className="sheet-head">
          <div className="sheet-meta">
            <h2 id="share-title" className="brief-title">
              Share
            </h2>
            <span className="spacer" />
            <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
              <Icon name="x" small />
            </button>
          </div>
          <p className="hint">
            The design is inside the link itself. Nothing is uploaded, and anyone with the link can watch it
            and edit a copy.
          </p>
        </header>
        <div className="sheet-body">
          {moments.length > 0 && (
            <label className="maker-tick">
              <input
                type="checkbox"
                checked={withRun}
                onChange={(event) => setWithRun(event.target.checked)}
              />{" "}
              Replay this run, with {moments.length === 1 ? "the change" : `the ${moments.length} changes`}{" "}
              made during it
            </label>
          )}
          <CopyField label="Link" text={link} />
          <CopyField label="Embed in a web page" text={link && embedCode(link)} />
          {local && (
            <p className="hint">
              The app runs on this computer, so the link works only here. Export the design to send it to
              someone else.
            </p>
          )}
          {!local && link.length > LONG_LINK && (
            <p className="hint">
              The link is {link.length.toLocaleString("en-US")} characters long, which some chat apps cut
              short.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

function CopyField({ label, text }: { label: string; text: string }) {
  const id = useId();
  const [copied, setCopied] = useState<string>();
  return (
    <div className="maker-text">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="copy-field">
        <input
          id={id}
          className="input"
          type="text"
          readOnly
          value={text}
          onFocus={(event) => event.target.select()}
        />
        <button
          type="button"
          className="btn"
          disabled={!text}
          onClick={() => {
            // Without permission to use the clipboard, the text can still be selected and copied by hand.
            void navigator.clipboard?.writeText(text).then(
              () => setCopied(text),
              () => document.getElementById(id)?.focus(),
            );
          }}
          aria-label={`Copy: ${label}`}
        >
          {copied === text && text ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
