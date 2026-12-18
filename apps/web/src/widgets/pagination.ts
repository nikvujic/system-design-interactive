/**
 * A feed listed newest first, five posts a page. Between loading page 1 and page 2, posts may be
 * added or deleted. Offset pagination asks for "skip 5, take 5"; cursor pagination asks for "the 5
 * posts older than the last one I saw".
 */
export type Method = "offset" | "cursor";
export type Change = "none" | "newPosts" | "deleted";

export const PAGE_SIZE = 5;
/** Posts 1 to 20 at the start; a higher number is newer. */
const START = Array.from({ length: 20 }, (_, i) => 20 - i);

/** The feed after the change: two new posts on top, or post 18 (on page 1) deleted. */
function feedAfter(change: Change): number[] {
  if (change === "newPosts") return [22, 21, ...START];
  if (change === "deleted") return START.filter((post) => post !== 18);
  return START;
}

export interface Pages {
  first: number[];
  second: number[];
  /** Posts shown on both pages. */
  repeated: number[];
  /** Posts that existed before page 1 was loaded, belong between the two pages, and were never shown. */
  skipped: number[];
}

/** Loads page 1, applies the change, then loads page 2 with the chosen method. */
export function loadTwoPages(method: Method, change: Change): Pages {
  const first = START.slice(0, PAGE_SIZE);
  const feed = feedAfter(change);
  const second =
    method === "offset"
      ? feed.slice(PAGE_SIZE, 2 * PAGE_SIZE)
      : feed.filter((post) => post < first.at(-1)!).slice(0, PAGE_SIZE);
  const repeated = second.filter((post) => first.includes(post));
  const oldest = second.at(-1) ?? 0;
  const skipped = feed.filter(
    (post) => START.includes(post) && post < first.at(-1)! && post > oldest && !second.includes(post),
  );
  return { first, second, repeated, skipped };
}

/**
 * Rows the database reads to answer page `page` (1 for the first). With an offset it reads and throws
 * away every row before the page; with a cursor and an index it starts right at the page.
 */
export function rowsRead(method: Method, page: number): number {
  return method === "offset" ? page * PAGE_SIZE : PAGE_SIZE;
}
