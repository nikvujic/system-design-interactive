import { type Design, type ParseResult, parseDraftDesign } from "@sdi/schema";

/** A design as a file's text: readable JSON, the same format `pnpm sim run` reads. */
export function designFileText(design: Design): string {
  return `${JSON.stringify(design, null, 2)}\n`;
}

/**
 * Reads a design file. Designs that cannot run yet are accepted (they may be work in progress);
 * anything that is not a design is refused with the reasons.
 */
export function readDesignFile(text: string): ParseResult {
  const json = parseJson(text);
  if (!json.ok) return json;
  if (typeof json.value === "object" && json.value !== null && "startingDesign" in json.value)
    return { ok: false, errors: ["This file is a problem. Open it from the Problems list."] };
  return parseDraftDesign(json.value);
}

/** A file's text as JSON, or why it is not. */
export function parseJson(text: string): { ok: true; value: unknown } | { ok: false; errors: string[] } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    return { ok: false, errors: [`Not valid JSON: ${(error as Error).message}`] };
  }
}

/** Offers the design as a file download in the browser. */
export function downloadDesign(design: Design, filename = "design.json"): void {
  downloadText(designFileText(design), filename);
}

/** Offers some JSON text as a file download in the browser. */
export function downloadText(text: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
