import type { Lesson } from "@sdi/schema";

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
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return lessons.filter((lesson) => {
    const haystack = text(lesson);
    return words.every((word) => haystack.includes(word));
  });
}
