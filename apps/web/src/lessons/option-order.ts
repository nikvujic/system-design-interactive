import type { Question } from "@sdi/schema";

/** A 32-bit hash of a text (FNV-1a with a final mix, so similar texts land far apart). */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}

/**
 * The order to show a question's options in, as indexes into `question.options`. Lessons are written
 * with the correct answer first, so showing them as written would give it away. The order comes from
 * the texts, so a question looks the same every time it is opened.
 */
export function optionOrder(question: Question): number[] {
  const rank = question.options.map((option) => hash(`${question.prompt}\n${option.text}`));
  return question.options.map((_, i) => i).sort((a, b) => rank[a]! - rank[b]! || a - b);
}
