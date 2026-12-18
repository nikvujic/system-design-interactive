/**
 * Searching posts by their words. Scanning means reading every post and checking it; an inverted index
 * keeps, for each word, the list of posts that contain it (its postings), so a query reads only the
 * lists of its words. A query for several words keeps the posts in every list.
 */
export const POSTS = [
  "Coffee and a long run before work",
  "Best coffee in the old town",
  "Long queue for the new phone",
  "Rain all day, coffee all day",
  "New running shoes, first long run",
  "The old phone still works",
];

/** The words of a text: lower case, letters only. */
export function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z]+/g) ?? [];
}

/** Each word's postings: the numbers of the posts that contain it, in order. */
export function buildIndex(posts: readonly string[]): Map<string, number[]> {
  const index = new Map<string, number[]>();
  posts.forEach((post, i) => {
    for (const word of new Set(words(post))) index.set(word, [...(index.get(word) ?? []), i]);
  });
  return index;
}

export interface Search {
  /** The posts matching every word of the query. */
  matches: number[];
  /** Each query word with its postings. */
  postings: { word: string; posts: number[] }[];
  /** Entries read from the index, against posts read by a scan. */
  indexReads: number;
  scanReads: number;
}

export function search(query: string, posts: readonly string[] = POSTS): Search {
  const index = buildIndex(posts);
  const postings = [...new Set(words(query))].map((word) => ({ word, posts: index.get(word) ?? [] }));
  const matches =
    postings.length === 0
      ? []
      : postings.reduce<number[]>(
          (kept, p, i) => (i === 0 ? p.posts : kept.filter((n) => p.posts.includes(n))),
          [],
        );
  return {
    matches,
    postings,
    indexReads: postings.reduce((sum, p) => sum + p.posts.length, 0),
    scanReads: posts.length,
  };
}
