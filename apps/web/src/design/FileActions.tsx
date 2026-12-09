import type { Design } from "@sdi/schema";
import { DESIGN_SCHEMA_VERSION } from "@sdi/schema";
import { useRef, useState } from "react";
import { EXAMPLES } from "../examples";
import { downloadDesign, readDesignFile } from "./files";

/** An empty canvas. */
const EMPTY_DESIGN: Design = { schemaVersion: DESIGN_SCHEMA_VERSION, nodes: [], edges: [] };

/**
 * Start a new design, load an example, or export the design as a JSON file and import one. The design is also
 * saved automatically in the browser; files are for keeping or sharing designs, and can be run with
 * `pnpm sim run`.
 */
export function FileActions({ design, onLoad }: { design: Design; onLoad: (design: Design) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const importFile = async (file: File) => {
    const result = readDesignFile(await file.text());
    if (result.ok) {
      setErrors([]);
      onLoad(result.design);
    } else {
      setErrors([`${file.name} is not a design:`, ...result.errors]);
    }
  };

  return (
    <section aria-label="Design file" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <strong style={{ fontSize: 12, textTransform: "uppercase", color: "#6b7280" }}>Design</strong>
      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          style={{ flex: 1 }}
          onClick={() => {
            setErrors([]);
            onLoad(EMPTY_DESIGN);
          }}
        >
          New
        </button>
        <select
          aria-label="Load example"
          style={{ flex: 2, minWidth: 0 }}
          value=""
          onChange={(event) => {
            const example = EXAMPLES.find((e) => e.file === event.target.value);
            if (example) {
              setErrors([]);
              onLoad(example.design);
            }
          }}
        >
          <option value="" disabled>
            Load example…
          </option>
          {EXAMPLES.map((example) => (
            <option key={example.file} value={example.file}>
              {example.title}
            </option>
          ))}
        </select>
      </div>
      <button type="button" onClick={() => downloadDesign(design)}>
        Export JSON
      </button>
      <button type="button" onClick={() => input.current?.click()}>
        Import JSON…
      </button>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importFile(file);
          // Allow importing the same file again.
          event.target.value = "";
        }}
      />
      <p style={{ fontSize: 12, color: "#6b7280", margin: 0 }}>
        Saved in this browser automatically. New and loading an example can be undone.
      </p>
      {errors.length > 0 && (
        <ul role="alert" style={{ fontSize: 12, color: "#991b1b", margin: 0, paddingLeft: 16 }}>
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
