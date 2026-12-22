import { type Problem, type ProblemParseResult, parseProblem } from "@sdi/schema";
import { downloadText, parseJson } from "../design/files";
import { OWN_PROBLEM_PREFIX } from "./author-problem";

/** A problem as a file's text: readable JSON, with its designs inside. */
export const problemFileText = (problem: Problem) => `${JSON.stringify(problem, null, 2)}\n`;

/** Offers the problem as a file download, named after its title. */
export function downloadProblem(problem: Problem): void {
  const name = problem.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  downloadText(problemFileText(problem), `${name || "problem"}.problem.json`);
}

/**
 * Reads a problem file. Its id gets the prefix of own problems if it lacks it, so a file can never take the
 * place of one of the app's problems.
 */
export function readProblemFile(text: string): ProblemParseResult {
  const json = parseJson(text);
  if (!json.ok) return json;
  if (typeof json.value === "object" && json.value !== null && "nodes" in json.value)
    return { ok: false, errors: ["This file is a design. Open it with Import in the Sandbox."] };
  const result = parseProblem(json.value);
  if (!result.ok || result.problem.id.startsWith(OWN_PROBLEM_PREFIX)) return result;
  return { ok: true, problem: { ...result.problem, id: `${OWN_PROBLEM_PREFIX}${result.problem.id}` } };
}
