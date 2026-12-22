import type { Lesson, Problem } from "@sdi/schema";

type SearchableLesson = Pick<Lesson, "title" | "summary" | "concepts"> & {
  steps: readonly { title: string; body: string }[];
};

/** An item found by a search, and where the query's words are. */
export interface Match<T> {
  item: T;
  /** All in the title; else all in the title, concepts and a lesson's summary; else further in the text. */
  found: "title" | "topic" | "text";
  /** For a lesson found by its text, the title of the first step that holds every word. */
  step?: string;
}

const ORDER = { title: 0, topic: 1, text: 2 };

/**
 * The lessons matching a search: every word of the query must appear in a lesson's title, summary, concepts
 * or steps, ignoring case. Title matches come first, then topics, then mentions in a step, each in their
 * usual order. An empty query lists every lesson.
 */
export function searchLessons<T extends SearchableLesson>(lessons: readonly T[], query: string): Match<T>[] {
  const holds = holder(query);
  return ranked(lessons, holds, (lesson) => ({
    topic: [lesson.title, lesson.summary, ...lesson.concepts],
    text: lesson.steps.flatMap((step) => [step.title, step.body]),
  })).map((match) => {
    if (match.found !== "text") return match;
    const step = match.item.steps.find(({ title, body }) => holds([title, body]));
    return step ? { ...match, step: step.title } : match;
  });
}

/** The problems matching a search, by their title, concepts and story, ordered as with lessons. */
export function searchProblems<T extends Pick<Problem, "title" | "concepts" | "story">>(
  problems: readonly T[],
  query: string,
): Match<T>[] {
  return ranked(problems, holder(query), ({ title, concepts, story }) => ({
    topic: [title, ...concepts],
    text: [story],
  }));
}

function ranked<T extends { title: string }>(
  items: readonly T[],
  holds: (texts: readonly string[]) => boolean,
  textsOf: (item: T) => { topic: string[]; text: string[] },
): Match<T>[] {
  return items
    .flatMap((item): Match<T>[] => {
      const { topic, text } = textsOf(item);
      if (holds([item.title])) return [{ item, found: "title" }];
      if (holds(topic)) return [{ item, found: "topic" }];
      return holds([...topic, ...text]) ? [{ item, found: "text" }] : [];
    })
    .sort((a, b) => ORDER[a.found] - ORDER[b.found]);
}

/** Whether some texts, taken together, hold every word of the query. */
function holder(query: string): (texts: readonly string[]) => boolean {
  // Hyphens count as spaces on both sides, so "rate-limiting" finds "rate limiting"; its parts must still be
  // next to each other, or "top-k" would match any text with "stop" and a "k".
  const plain = (text: string) => text.toLowerCase().replace(/-+/g, " ");
  const words = query
    .split(/\s+/)
    .map((word) => plain(word).trim())
    .filter(Boolean);
  return (texts) => {
    const haystack = plain(texts.join(" "));
    return words.every((word) => haystack.includes(word));
  };
}
