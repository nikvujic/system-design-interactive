import { PROBLEMS } from "@sdi/content";
import { type Design, type Problem, parseDraftDesign, ruleViolations } from "@sdi/schema";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useDesignStore } from "../design/design-store";
import { twoServers } from "../examples";

/** The free-form editor's slot in `drafts`. Problem ids never contain a colon. */
export const SANDBOX = "sandbox:";

export interface WorkspaceState {
  /** What is open: the sandbox, or a problem by id. */
  open: string;
  /** Problems mode with no problem chosen shows the problem list. */
  choosingProblem: boolean;
  /** The design last edited in each slot (the sandbox and each problem), saved when switching away. */
  drafts: Record<string, Design>;
  /** Problems whose check passed, by id. */
  solved: string[];
  /** Saves the open design and opens the sandbox's draft. */
  openSandbox(): void;
  /** Shows the problem list. */
  chooseProblem(): void;
  /** Saves the open design and opens a problem: its draft, or its starting design the first time. */
  openProblem(id: string): void;
  markSolved(id: string): void;
}

export const WORKSPACE_STORAGE_KEY = "sdi.workspace";

/** The problem with this id, if there is one. */
export function findProblem(id: string): Problem | undefined {
  return PROBLEMS.find((problem) => problem.id === id);
}

/** A saved draft, checked like any saved design, or `undefined` if it is missing or no longer valid. */
function restoreDraft(saved: unknown): Design | undefined {
  if (saved === undefined) return undefined;
  const parsed = parseDraftDesign(saved);
  return parsed.ok ? parsed.design : undefined;
}

/**
 * The design to show for the open slot after loading from the device, or `undefined` when the restored
 * design already fits it. The open design and the open slot are saved separately, so they can disagree:
 * a problem that no longer exists falls back to the sandbox while its design is still the open one, and
 * a design that failed to restore is replaced by a default. A problem's design fits when it keeps the
 * problem's rules, which the editor never lets it break.
 */
export function designForSlot(
  open: string,
  design: Design,
  drafts: Record<string, Design>,
  fellBackToSandbox: boolean,
): Design | undefined {
  if (open === SANDBOX) return fellBackToSandbox ? (restoreDraft(drafts[SANDBOX]) ?? twoServers) : undefined;
  const problem = findProblem(open);
  if (!problem || ruleViolations(problem, design).length === 0) return undefined;
  return restoreDraft(drafts[open]) ?? problem.startingDesign;
}

/** Set while loading when the saved open problem no longer exists. */
let fellBackToSandbox = false;

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set, get) => {
      /** Keeps the open design in its slot, then shows `next`'s design without carrying over undo history. */
      const switchTo = (next: string, fallback: Design) => {
        const { open, drafts } = get();
        const current = useDesignStore.getState().design;
        const saved = { ...drafts, [open]: current };
        set({ open: next, choosingProblem: false, drafts: saved });
        useDesignStore.getState().replaceDesign(restoreDraft(saved[next]) ?? fallback);
      };
      return {
        open: SANDBOX,
        choosingProblem: false,
        drafts: {},
        solved: [],
        openSandbox: () => {
          if (get().open === SANDBOX) {
            set({ choosingProblem: false });
            return;
          }
          switchTo(SANDBOX, twoServers);
        },
        chooseProblem: () => set({ choosingProblem: true }),
        openProblem: (id) => {
          const problem = findProblem(id);
          if (!problem) return;
          if (get().open === id) {
            set({ choosingProblem: false });
            return;
          }
          switchTo(id, problem.startingDesign);
        },
        markSolved: (id) => {
          if (!get().solved.includes(id)) set({ solved: [...get().solved, id] });
        },
      };
    },
    {
      name: WORKSPACE_STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ open, drafts, solved }) => ({ open, drafts, solved }),
      // A problem that no longer exists falls back to the sandbox.
      merge: (saved, current) => {
        const state = { ...current, ...(saved as Partial<WorkspaceState>) };
        if (state.open === SANDBOX || findProblem(state.open)) return state;
        fellBackToSandbox = true;
        return { ...state, open: SANDBOX };
      },
      // The design store loads first (this store imports it); make sure it shows the open slot's design.
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        const replacement = designForSlot(
          state.open,
          useDesignStore.getState().design,
          state.drafts,
          fellBackToSandbox,
        );
        if (replacement) useDesignStore.getState().replaceDesign(replacement);
      },
    },
  ),
);

/** The open problem, or `undefined` in the sandbox. */
export function useOpenProblem(): Problem | undefined {
  const open = useWorkspaceStore((state) => state.open);
  return open === SANDBOX ? undefined : findProblem(open);
}
