import type { Design } from "@sdi/schema";
import { useRef, useState } from "react";
import { twoServers } from "../examples";
import { downloadDesign, readDesignFile } from "./files";

/**
 * Export the design as a JSON file, import one, or start over from the example. The design is also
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
      <button
        type="button"
        onClick={() => {
          if (window.confirm("Replace the current design with the example? Export it first to keep it.")) {
            setErrors([]);
            onLoad(twoServers);
          }
        }}
      >
        Load example
      </button>
      <p style={{ fontSize: 12, color: "#6b7280", margin: 0 }}>Saved in this browser automatically.</p>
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
