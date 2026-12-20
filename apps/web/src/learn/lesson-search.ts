import type { Lesson, Problem } from "@sdi/schema";

type Searchable = Pick<Lesson, "id" | "title" | "summary" | "concepts"> & {
  steps: readonly { title: string; body: string }[];
};

/** Concepts are written as slugs ("hit-rate"); searching treats them as words. */
const text = (lesson: Searchable) =>
  [lesson.title, lesson.summary, ...lesson.concepts.map((c) => c.replaceAll("-", " "))]
    .concat(lesson.steps.flatMap((step) => [step.title, step.body]))
    .join(" ")
    .toLowerCase();

/**
 * The lessons matching a search, in their usual order: every word of the query must appear in a
 * lesson's title, summary, concepts or steps, ignoring case. An empty query lists every lesson.
 */
export function searchLessons<T extends Searchable>(lessons: readonly T[], query: string): T[] {
  return lessons.filter(matcher(query, text));
}

/** The problems matching a search, in their usual order, by their title, concepts and story, as with lessons. */
export function searchProblems<T extends Pick<Problem, "title" | "concepts" | "story">>(
  problems: readonly T[],
  query: string,
): T[] {
  return problems.filter(
    matcher(query, ({ title, concepts, story }) =>
      [title, ...concepts.map((c) => c.replaceAll("-", " ")), story].join(" ").toLowerCase(),
    ),
  );
}

/** Whether an item's text holds every word of the query. */
function matcher<T>(query: string, textOf: (item: T) => string): (item: T) => boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (item) => {
    const haystack = textOf(item);
    return words.every((word) => haystack.includes(word));
  };
}
