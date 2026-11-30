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
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return { ok: false, errors: [`Not valid JSON: ${(error as Error).message}`] };
  }
  return parseDraftDesign(json);
}

/** Offers the design as a file download in the browser. */
export function downloadDesign(design: Design, filename = "design.json"): void {
  const url = URL.createObjectURL(new Blob([designFileText(design)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
