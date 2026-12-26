import { LESSONS, PROBLEMS } from "@sdi/content";
import {
  type Design,
  type Lesson,
  type PhasedProblem,
  type Problem,
  parseDraftDesign,
  problemPhase,
  ruleViolations,
  withTraffic,
  withWorkSettings,
} from "@sdi/schema";
import { createContext, useContext } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useDesignStore } from "../design/design-store";
import { twoServers } from "../examples";
import { useOwnProblems } from "./own-problems";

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

export const FIRST_STEP: StepProgress = { step: 0, reached: 0, done: [] };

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
  /** The lesson the learner last got further in, or went back to, by id; looking into one does not count. */
  lastLesson: string | undefined;
  /** Whether the first-visit greeting was closed. */
  welcomed: boolean;
  /** The phase each problem with phases is in, by problem id; 0, the first, when absent. */
  phases: Record<string, number>;
  /** The design each problem's current later phase started from, by problem id: its "starting design". */
  phaseStarts: Record<string, Design>;
  /** Starts a problem over from its first phase and starting design, forgetting its phases and draft. */
  restartProblem(problemId: string): void;
  /**
   * Moves a problem to its next phase, if it has one: the open design keeps everything built so far
   * and takes the new phase's traffic, and the previous phase's guide is closed.
   */
  advancePhase(problemId: string): void;
  /** Saves the open design and opens the sandbox's draft. */
  openSandbox(): void;
  /** Shows the problem list. */
  chooseProblem(): void;
  /** Saves the open design and opens a problem: its draft, or its starting design the first time. */
  openProblem(id: string): void;
  markSolved(id: string): void;
  /**
   * Adds a problem of the learner's own and opens it. A new version of one replaces it and starts afresh; the
   * same one again just opens.
   */
  openOwnProblem(problem: Problem): void;
  /** Whether opening this problem would replace a version the learner has worked on, losing that work. */
  forgetsWork(problem: Problem): boolean;
  /** Removes a problem of the learner's own, with its design and progress. */
  removeOwnProblem(id: string): void;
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
  dismissWelcome(): void;
  /** Marks a lesson finished, or no longer finished, by hand; its steps' progress stays as it is. */
  toggleFinished(lessonId: string): void;
}

/** Whether to greet a first visit: nothing begun yet, and the greeting not closed. */
export function isFirstVisit(state: WorkspaceState): boolean {
  const begun =
    Object.keys(state.progress).length > 0 ||
    Object.keys(state.drafts).length > 0 ||
    state.finished.length > 0;
  return !state.welcomed && !begun && state.open === SANDBOX && state.choosing === undefined;
}

export const WORKSPACE_STORAGE_KEY = "sdi.workspace";

/** The problem with this id, one of the app's or the learner's own, if there is one. */
export function findProblem(id: string): Problem | undefined {
  return [...PROBLEMS, ...useOwnProblems.getState().problems].find((problem) => problem.id === id);
}

/** Whether a problem has the id of one there is, but differs from it. */
function isNewVersion(problem: Problem): boolean {
  const known = findProblem(problem.id);
  return known !== undefined && JSON.stringify(known) !== JSON.stringify(problem);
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
  phases: Record<string, number> = {},
  phaseStarts: Record<string, Design> = {},
): Design | undefined {
  if (open === SANDBOX) return fellBackToSandbox ? (restoreDraft(drafts[SANDBOX]) ?? twoServers) : undefined;
  // Lessons have no rules, so any design fits.
  if (findLesson(open)) return undefined;
  // The rules of the phase the problem is in, whose locks expect its traffic.
  const problem = findPhasedProblem(open, phases[open] ?? 0, phaseStarts);
  if (!problem) return undefined;
  if (ruleViolations(problem, design).length === 0) return undefined;
  // A design saved when times could still be edited keeps everything else.
  const corrected = withWorkSettings(problem, design);
  if (ruleViolations(problem, corrected).length === 0) return corrected;
  const draft = restoreDraft(drafts[open]);
  return draft ? withWorkSettings(problem, draft) : problem.startingDesign;
}

/** Each problem's phases, made once, so components see the same object until the phase changes. */
const phased = new Map<string, PhasedProblem>();

/** Forgets a problem's phases made so far, after it moves to another phase or starts over. */
function forgetPhases(id: string) {
  for (const key of [...phased.keys()]) if (key.startsWith(`${id}#`)) phased.delete(key);
}

/**
 * A problem as it stands in a phase, the same object every time for the same problem and phase. A
 * later phase starts from the design the learner brought into it, when the workspace has it.
 */
export function findPhasedProblem(
  id: string,
  phase: number,
  phaseStarts: Record<string, Design> = useWorkspaceStore.getState().phaseStarts,
): PhasedProblem | undefined {
  const problem = findProblem(id);
  if (!problem) return undefined;
  const key = `${id}#${phase}`;
  let known = phased.get(key);
  if (!known) {
    const view = problemPhase(problem, phase);
    const brought = view.phaseIndex > 0 ? phaseStarts[id] : undefined;
    known = brought ? { ...view, startingDesign: withWorkSettings(view, brought) } : view;
    phased.set(key, known);
  }
  return known;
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
        const draft = restoreDraft(saved[next]);
        const problem = findPhasedProblem(next, get().phases[next] ?? 0);
        useDesignStore
          .getState()
          .replaceDesign(draft ? (problem ? withWorkSettings(problem, draft) : draft) : fallback);
      };
      /** Changes the progress of one lesson or guide. */
      const update = (id: string, change: (current: StepProgress) => StepProgress) => {
        const current = get().progress[id] ?? FIRST_STEP;
        const next = change(current);
        set({ progress: { ...get().progress, [id]: next } });
        const further = next.reached > current.reached || next.done.length > current.done.length;
        if (further && findLesson(lessonSlot(id))) set({ lastLesson: id });
      };
      /** Forgets everything about a problem: its design, phases, guide and whether it was solved. */
      const forgetProblem = (id: string) => {
        const without = <T>({ [id]: _dropped, ...rest }: Record<string, T>) => rest;
        const { drafts, phases, phaseStarts, progress, solved } = get();
        forgetPhases(id);
        set({
          drafts: without(drafts),
          phases: without(phases),
          phaseStarts: without(phaseStarts),
          progress: without(progress),
          solved: solved.filter((other) => other !== id),
        });
      };
      return {
        open: SANDBOX,
        choosing: undefined,
        drafts: {},
        solved: [],
        progress: {},
        finished: [],
        lastLesson: undefined,
        welcomed: false,
        phases: {},
        phaseStarts: {},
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
          switchTo(
            id,
            findPhasedProblem(id, get().phases[id] ?? 0)?.startingDesign ?? problem.startingDesign,
          );
        },
        advancePhase: (id) => {
          const problem = findProblem(id);
          if (!problem) return;
          const current = get().phases[id] ?? 0;
          if (current >= problem.phases.length) return;
          const traffic = problem.phases[current]!.traffic;
          const design = get().open === id ? useDesignStore.getState().design : get().drafts[id];
          const brought = withTraffic(design ?? problem.startingDesign, traffic);
          const { [id]: _closed, ...progress } = get().progress;
          forgetPhases(id);
          set({
            phases: { ...get().phases, [id]: current + 1 },
            phaseStarts: { ...get().phaseStarts, [id]: brought },
            drafts: { ...get().drafts, [id]: brought },
            progress,
          });
          // A fresh history: undoing into the previous phase would bring back its traffic, which the
          // new phase's locks no longer allow.
          if (get().open === id) useDesignStore.getState().replaceDesign(brought);
        },
        restartProblem: (id) => {
          const problem = findProblem(id);
          if (!problem) return;
          const { [id]: _phase, ...phases } = get().phases;
          const { [id]: _start, ...phaseStarts } = get().phaseStarts;
          const { [id]: _draft, ...drafts } = get().drafts;
          const { [id]: _guide, ...progress } = get().progress;
          forgetPhases(id);
          set({ phases, phaseStarts, drafts, progress });
          if (get().open === id) useDesignStore.getState().replaceDesign(problem.startingDesign);
        },
        markSolved: (id) => {
          if (!get().solved.includes(id)) set({ solved: [...get().solved, id] });
        },
        forgetsWork: (problem) => {
          const { open, drafts, solved } = get();
          return (
            isNewVersion(problem) &&
            (open === problem.id || drafts[problem.id] !== undefined || solved.includes(problem.id))
          );
        },
        openOwnProblem: (problem) => {
          if (findProblem(problem.id) && !isNewVersion(problem)) {
            get().openProblem(problem.id);
            return;
          }
          // Leaving an earlier version first saves its design, which is then forgotten with the rest.
          if (get().open === problem.id) switchTo(SANDBOX, twoServers);
          forgetProblem(problem.id);
          useOwnProblems.getState().add(problem);
          get().openProblem(problem.id);
        },
        removeOwnProblem: (id) => {
          const { choosing } = get();
          if (get().open === id) {
            switchTo(SANDBOX, twoServers);
            set({ choosing });
          }
          forgetProblem(id);
          useOwnProblems.getState().remove(id);
        },
        chooseLesson: () => set({ choosing: "lesson" }),
        openLesson: (id) => {
          const slot = lessonSlot(id);
          const lesson = findLesson(slot);
          if (!lesson) return;
          if (!get().progress[id]) update(id, () => FIRST_STEP);
          if (get().progress[id]!.reached > 0 || get().progress[id]!.done.length > 0) set({ lastLesson: id });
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
        dismissWelcome: () => set({ welcomed: true }),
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
      partialize: ({
        open,
        drafts,
        solved,
        progress,
        finished,
        lastLesson,
        welcomed,
        phases,
        phaseStarts,
      }) => ({
        open,
        drafts,
        solved,
        progress,
        finished,
        lastLesson,
        welcomed,
        phases,
        phaseStarts,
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
          state.phases,
          state.phaseStarts,
        );
        if (replacement) useDesignStore.getState().replaceDesign(replacement);
      },
    },
  ),
);

/** True around a design that is not the workspace's, such as a shared run: no open problem or lesson applies. */
export const OutsideWorkspace = createContext(false);

/** The open problem as it stands in its current phase, or `undefined` in the sandbox. */
export function useOpenProblem(): PhasedProblem | undefined {
  const outside = useContext(OutsideWorkspace);
  const open = useWorkspaceStore((state) => state.open);
  const phase = useWorkspaceStore((state) => state.phases[open] ?? 0);
  return outside || open === SANDBOX ? undefined : findPhasedProblem(open, phase);
}

/** The open lesson, if a lesson is open. */
export function useOpenLesson(): Lesson | undefined {
  const outside = useContext(OutsideWorkspace);
  const lesson = findLesson(useWorkspaceStore((state) => state.open));
  return outside ? undefined : lesson;
}
