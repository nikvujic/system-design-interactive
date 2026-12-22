import { parseSharedRun, type SharedRun, type SharedRunParseResult } from "@sdi/schema";

/**
 * Links that carry a whole run. The run sits compressed in the address's fragment, the part after "#",
 * which browsers do not send to the server, so sharing stores nothing anywhere.
 */
const PREFIX = "#run=";

/** The largest run a link may unpack to. A small link can unpack to far more than any real design needs. */
const MAX_BYTES = 4_000_000;

/** The code of the run in an address's fragment, if it holds one. */
export function sharedCode(hash: string): string | undefined {
  return hash.startsWith(PREFIX) ? hash.slice(PREFIX.length) : undefined;
}

/** A link that opens this run, at the page's own address. */
export async function shareLink(run: SharedRun, page: string): Promise<string> {
  const text = new TextEncoder().encode(JSON.stringify(run));
  const packed = await readAll(through(text, new CompressionStream("deflate-raw")), Number.POSITIVE_INFINITY);
  const base64 = btoa(Array.from(packed, (byte) => String.fromCharCode(byte)).join(""));
  // The URL-safe alphabet, without padding.
  const code = base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  return `${page.split("#")[0]}${PREFIX}${code}`;
}

/** HTML that shows this link inside another page. */
export function embedCode(link: string): string {
  return `<iframe src="${link.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}" title="System design simulation" width="100%" height="560" style="border: 0"></iframe>`;
}

/** Reads the run in a link's code. Links come from anywhere, so everything in one is checked. */
export async function readSharedCode(code: string): Promise<SharedRunParseResult> {
  let json: unknown;
  try {
    const binary = atob(code.replaceAll("-", "+").replaceAll("_", "/"));
    const packed = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const text = await readAll(through(packed, new DecompressionStream("deflate-raw")), MAX_BYTES);
    json = JSON.parse(new TextDecoder().decode(text));
  } catch {
    return { ok: false, errors: ["The link is incomplete or damaged. Copy the whole link and try again."] };
  }
  return parseSharedRun(json);
}

const through = (bytes: Uint8Array<ArrayBuffer>, transform: CompressionStream | DecompressionStream) =>
  new Blob([bytes]).stream().pipeThrough(transform);

/** The stream's bytes; throws once there are more than `limit`, without reading the rest. */
async function readAll(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = stream.getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.length;
    if (size > limit) {
      await reader.cancel();
      throw new RangeError("Too large");
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}
