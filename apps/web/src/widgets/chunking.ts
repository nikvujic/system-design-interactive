/**
 * How a sync client cuts a file into chunks, so an edit uploads only the chunks that changed. A chunk
 * is known by a hash of its contents: one the server already has is never sent again.
 *
 * Fixed-size chunks cut every few bytes, so inserting near the start shifts every later boundary and
 * changes every chunk. Content-defined chunks cut where the content itself says so (where a hash of
 * the last few characters hits a chosen value), so boundaries move with the text and an insert
 * changes only the chunks around it.
 */
export type Chunking = "fixed" | "content";
export type Edit = "none" | "changeWord" | "insertAtStart" | "appendAtEnd";

export const ORIGINAL =
  "meeting notes: the team agreed to ship the sync client on friday, fix the upload retries first, and review the storage costs next week.";

const FIXED_SIZE = 12;
/** Content-defined chunks: at least this long, at most this long, cut where the window's hash hits 0. */
const MIN = 6;
const MAX = 24;
const WINDOW = 4;
const DIVISOR = 7;

/** The text after an edit. */
export function edited(edit: Edit): string {
  switch (edit) {
    case "none":
      return ORIGINAL;
    case "changeWord":
      return ORIGINAL.replace("friday", "monday");
    case "insertAtStart":
      return `draft. ${ORIGINAL}`;
    case "appendAtEnd":
      return `${ORIGINAL} lunch is at noon.`;
  }
}

/** A small hash of a string, the same every time, standing in for a chunk's content hash. */
export function contentHash(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619) >>> 0;
  return hash.toString(16).padStart(8, "0").slice(0, 6);
}

/** Cuts a text into chunks with the chosen method. */
export function chunk(text: string, method: Chunking): string[] {
  const chunks: string[] = [];
  let start = 0;
  if (method === "fixed") {
    for (let i = 0; i < text.length; i += FIXED_SIZE) chunks.push(text.slice(i, i + FIXED_SIZE));
    return chunks;
  }
  for (let i = 0; i < text.length; i++) {
    const length = i - start + 1;
    const window = text.slice(Math.max(0, i - WINDOW + 1), i + 1);
    let sum = 0;
    for (const char of window) sum += char.charCodeAt(0);
    if ((length >= MIN && sum % DIVISOR === 0) || length >= MAX) {
      chunks.push(text.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < text.length) chunks.push(text.slice(start));
  return chunks;
}

export interface Sync {
  /** The edited file's chunks, each with whether the server lacks it and it must be uploaded. */
  chunks: { text: string; hash: string; upload: boolean; start: number }[];
  uploaded: number;
  /** Characters uploaded, against the whole file's. */
  uploadedChars: number;
  totalChars: number;
}

/** What syncing the edited file sends, when the server already holds every chunk of the original. */
export function sync(method: Chunking, edit: Edit): Sync {
  const known = new Set(chunk(ORIGINAL, method).map(contentHash));
  let start = 0;
  const chunks = chunk(edited(edit), method).map((text) => {
    const hash = contentHash(text);
    const placed = { text, hash, upload: !known.has(hash), start };
    start += text.length;
    return placed;
  });
  const sent = chunks.filter((c) => c.upload);
  return {
    chunks,
    uploaded: sent.length,
    uploadedChars: sent.reduce((sum, c) => sum + c.text.length, 0),
    totalChars: edited(edit).length,
  };
}
