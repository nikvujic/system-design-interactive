import { GLOSSARY, type GlossaryEntry } from "@sdi/content";

/**
 * Glossary entries matching a search, alphabetically: every word of the query must appear in the term
 * or its definition, ignoring case. Terms whose name matches come before those matched only by their
 * definition. An empty query lists every entry.
 */
export function searchGlossary(query: string): GlossaryEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const entries = Object.values(GLOSSARY) as GlossaryEntry[];
  const matches = entries.filter((entry) => {
    const text = `${entry.term} ${entry.definition}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const inName = (entry: GlossaryEntry) =>
    words.length > 0 && words.every((w) => entry.term.toLowerCase().includes(w));
  return matches.sort((a, b) => Number(inName(b)) - Number(inName(a)) || a.term.localeCompare(b.term));
}
