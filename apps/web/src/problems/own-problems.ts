import { type Problem, parseProblem } from "@sdi/schema";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { ProblemDraft } from "./author-problem";
import { emptyDraft, OWN_PROBLEM_PREFIX } from "./author-problem";

interface OwnProblemsState {
  /** Problems made in the app or opened from a file, in the order they were added. */
  problems: Problem[];
  /** The problem being made in the Sandbox. */
  draft: ProblemDraft;
  /** Whether the form for the draft is open over the Sandbox. */
  making: boolean;
  setMaking(making: boolean): void;
  /** Fills the form with another draft, in place of the one there. */
  edit(draft: ProblemDraft): void;
  setDraft(changes: Partial<ProblemDraft>): void;
  /** Empties the form for another problem. The ones added to the list stay. */
  startOver(): void;
  /** Adds a problem, or replaces the one with its id. */
  add(problem: Problem): void;
  remove(id: string): void;
}

const newId = () => `${OWN_PROBLEM_PREFIX}${crypto.randomUUID().slice(0, 8)}`;

/**
 * The learner's own problems and the one being made, kept on the device. Apart from the workspace store,
 * which looks problems up here while it loads.
 */
export const useOwnProblems = create<OwnProblemsState>()(
  persist(
    (set, get) => ({
      problems: [],
      draft: emptyDraft(newId()),
      making: false,
      setMaking: (making) => set({ making }),
      edit: (draft) => set({ draft, making: true }),
      setDraft: (changes) => set({ draft: { ...get().draft, ...changes } }),
      startOver: () => set({ draft: emptyDraft(newId()) }),
      add: (problem) => {
        const { problems } = get();
        const known = problems.some(({ id }) => id === problem.id);
        set({
          problems: known
            ? problems.map((other) => (other.id === problem.id ? problem : other))
            : [...problems, problem],
        });
      },
      remove: (id) => set({ problems: get().problems.filter((problem) => problem.id !== id) }),
    }),
    {
      name: "sdi.problems",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ problems, draft }) => ({ problems, draft }),
      // Checked again on loading, as a file is: a problem saved by an older version is upgraded, or left out.
      merge: (saved, current) => {
        const { problems = [], draft } = (saved ?? {}) as Partial<OwnProblemsState>;
        return {
          ...current,
          problems: problems.flatMap((problem) => {
            const parsed = parseProblem(problem);
            return parsed.ok ? [parsed.problem] : [];
          }),
          draft: { ...current.draft, ...draft },
        };
      },
    },
  ),
);
