import { useState } from "react";
import { type Chunking, type Edit, sync } from "./chunking";

const METHODS: { id: Chunking; label: string }[] = [
  { id: "fixed", label: "Fixed size: a chunk every 12 characters" },
  { id: "content", label: "Content-defined: cut where the text itself says" },
];
const EDITS: { id: Edit; label: string }[] = [
  { id: "changeWord", label: "Change a word" },
  { id: "insertAtStart", label: "Insert at the start" },
  { id: "appendAtEnd", label: "Add at the end" },
];

/**
 * A note synced in chunks: after an edit, the chunks the server does not have yet are highlighted;
 * only those are uploaded.
 */
export function ChunkingWidget() {
  const [method, setMethod] = useState<Chunking>("fixed");
  const [edit, setEdit] = useState<Edit>("insertAtStart");
  const result = sync(method, edit);
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">How the client cuts the file</legend>
        {METHODS.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="chunking-method"
              checked={method === option.id}
              onChange={() => setMethod(option.id)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <div className="geo-places">
        <span className="caption">The edit</span>
        {EDITS.map((option) => (
          <button
            key={option.id}
            type="button"
            className="btn"
            aria-pressed={edit === option.id}
            onClick={() => setEdit(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <ol className="chunk-list" aria-label="Chunks of the edited file">
        {result.chunks.map((chunk) => (
          <li
            key={chunk.start}
            className={chunk.upload ? "upload" : undefined}
            title={`hash ${chunk.hash}${chunk.upload ? ": new, uploaded" : ": the server has it"}`}
          >
            {chunk.text.replaceAll(" ", "·")}
          </li>
        ))}
      </ol>
      <p className={`widget-verdict ${result.uploaded > 2 ? "bad" : "ok"}`} role="status">
        Uploads {result.uploaded} of {result.chunks.length} chunks: {result.uploadedChars} of{" "}
        {result.totalChars} characters.
      </p>
    </div>
  );
}
