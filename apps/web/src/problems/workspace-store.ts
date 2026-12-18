import { LESSONS, PROBLEMS } from "@sdi/content";
import { type Design, type Lesson, type Problem, parseDraftDesign, ruleViolations } from "@sdi/schema";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useDesignStore } from "../design/design-store";
import { twoServers } from "../examples";

/** The free-form editor's slot in `drafts`. Problem and lesson ids never contain a colon. */
export const SANDBOX = "sandbox:";

/** A lesson's slot in `drafts` and in `open`. */
export const lessonSlot = (id: string) => `lesson:${id}`;

/** How far a learner got in one lesson or problem guide. */
export interface StepProgress {
  /** The step shown, counted from 0. */
  step: number;
  /** The furthest step shown so far. */
  reached: number;
  /** Steps whose task is done, which stay done. */
  done: number[];
}

const FIRST_STEP: StepProgress = { step: 0, reached: 0, done: [] };

export interface WorkspaceState {
  /** What is open: the sandbox, a problem by id, or a lesson by its slot. */
  open: string;
  /** Shows the list of problems or lessons in place of what is open. */
  choosing: "problem" | "lesson" | undefined;
  /** The design last edited in each slot (the sandbox, each problem and lesson), saved when switching away. */
  drafts: Record<string, Design>;
  /** Problems whose check passed, by id. */
  solved: string[];
  /** Progress in each lesson and problem guide started, by lesson or problem id. */
  progress: Record<string, StepProgress>;
  /** Lessons finished, by id. */
  finished: string[];
  /** Saves the open design and opens the sandbox's draft. */
  openSandbox(): void;
  /** Shows the problem list. */
  chooseProblem(): void;
  /** Saves the open design and opens a problem: its draft, or its starting design the first time. */
  openProblem(id: string): void;
  markSolved(id: string): void;
  /** Shows the lesson list. */
  chooseLesson(): void;
  /** Saves the open design and opens a lesson where it was left, or at its start the first time. */
  openLesson(id: string): void;
  /** Starts a lesson again from its first step and starting design. */
  restartLesson(id: string): void;
  /** Shows a step of a lesson or problem guide; for a guide not started yet, this starts it. */
  showStep(id: string, step: number): void;
  markStepDone(id: string, step: number): void;
  /** Closes a problem's guide, forgetting how far it got. */
  closeGuide(problemId: string): void;
  markFinished(lessonId: string): void;
  /** Marks a lesson finished, or no longer finished, by hand; its steps' progress stays as it is. */
  toggleFinished(lessonId: string): void;
}

export const WORKSPACE_STORAGE_KEY = "sdi.workspace";

/** The problem with this id, if there is one. */
export function findProblem(id: string): Problem | undefined {
  return PROBLEMS.find((problem) => problem.id === id);
}

/** The lesson open in this slot, if it is a lesson's. */
export function findLesson(slot: string): Lesson | undefined {
  return LESSONS.find((lesson) => lessonSlot(lesson.id) === slot);
}

/** Whether a slot names something that exists. */
const slotExists = (slot: string) =>
  slot === SANDBOX || findProblem(slot) !== undefined || findLesson(slot) !== undefined;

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
  // Lessons have no rules, so any design fits.
  if (findLesson(open)) return undefined;
  const problem = findProblem(open);
  if (!problem || ruleViolations(problem, design).length === 0) return undefined;
  return restoreDraft(drafts[open]) ?? problem.startingDesign;
}

/** Set while loading when the saved open problem or lesson no longer exists. */
let fellBackToSandbox = false;

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set, get) => {
      /** Keeps the open design in its slot, then shows `next`'s design without carrying over undo history. */
      const switchTo = (next: string, fallback: Design) => {
        const { open, drafts } = get();
        const current = useDesignStore.getState().design;
        const saved = { ...drafts, [open]: current };
        set({ open: next, choosing: undefined, drafts: saved });
        useDesignStore.getState().replaceDesign(restoreDraft(saved[next]) ?? fallback);
      };
      /** Changes the progress of one lesson or guide. */
      const update = (id: string, change: (current: StepProgress) => StepProgress) => {
        const current = get().progress[id] ?? FIRST_STEP;
        set({ progress: { ...get().progress, [id]: change(current) } });
      };
      return {
        open: SANDBOX,
        choosing: undefined,
        drafts: {},
        solved: [],
        progress: {},
        finished: [],
        openSandbox: () => {
          if (get().open === SANDBOX) {
            set({ choosing: undefined });
            return;
          }
          switchTo(SANDBOX, twoServers);
        },
        chooseProblem: () => set({ choosing: "problem" }),
        openProblem: (id) => {
          const problem = findProblem(id);
          if (!problem) return;
          if (get().open === id) {
            set({ choosing: undefined });
            return;
          }
          switchTo(id, problem.startingDesign);
        },
        markSolved: (id) => {
          if (!get().solved.includes(id)) set({ solved: [...get().solved, id] });
        },
        chooseLesson: () => set({ choosing: "lesson" }),
        openLesson: (id) => {
          const slot = lessonSlot(id);
          const lesson = findLesson(slot);
          if (!lesson) return;
          if (!get().progress[id]) update(id, () => FIRST_STEP);
          if (get().open === slot) {
            set({ choosing: undefined });
            return;
          }
          switchTo(slot, lesson.startingDesign);
        },
        restartLesson: (id) => {
          const slot = lessonSlot(id);
          const lesson = findLesson(slot);
          if (!lesson) return;
          update(id, () => FIRST_STEP);
          const { [slot]: _dropped, ...drafts } = get().drafts;
          set({ drafts });
          if (get().open === slot) useDesignStore.getState().replaceDesign(lesson.startingDesign);
        },
        showStep: (id, step) =>
          update(id, (current) => ({ ...current, step, reached: Math.max(current.reached ?? 0, step) })),
        markStepDone: (id, step) =>
          update(id, (current) =>
            current.done.includes(step) ? current : { ...current, done: [...current.done, step] },
          ),
        closeGuide: (problemId) => {
          const { [problemId]: _closed, ...rest } = get().progress;
          set({ progress: rest });
        },
        markFinished: (id) => {
          if (!get().finished.includes(id)) set({ finished: [...get().finished, id] });
        },
        toggleFinished: (id) => {
          const { finished } = get();
          set({ finished: finished.includes(id) ? finished.filter((f) => f !== id) : [...finished, id] });
        },
      };
    },
    {
      name: WORKSPACE_STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ open, drafts, solved, progress, finished }) => ({
        open,
        drafts,
        solved,
        progress,
        finished,
      }),
      // A problem or lesson that no longer exists falls back to the sandbox.
      merge: (saved, current) => {
        const state = { ...current, ...(saved as Partial<WorkspaceState>) };
        if (slotExists(state.open)) return state;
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

/** The open lesson, if a lesson is open. */
export function useOpenLesson(): Lesson | undefined {
  return findLesson(useWorkspaceStore((state) => state.open));
}
