import { LESSONS, PROBLEMS } from "@sdi/content";
import { beforeEach, describe, expect, it } from "vitest";
import { useDesignStore } from "../design/design-store";
import { twoServers } from "../examples";
import { useOwnProblems } from "./own-problems";
import {
  designForSlot,
  findPhasedProblem,
  isFirstVisit,
  lessonSlot,
  SANDBOX,
  useWorkspaceStore,
} from "./workspace-store";

const workspace = () => useWorkspaceStore.getState();
const designs = () => useDesignStore.getState();
const [first, second] = PROBLEMS as [(typeof PROBLEMS)[number], (typeof PROBLEMS)[number]];
const lesson = LESSONS[0] as (typeof LESSONS)[number];

beforeEach(() => {
  useWorkspaceStore.setState({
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
  });
  useOwnProblems.setState({ problems: [] });
  designs().replaceDesign(twoServers);
});

describe("problems of one's own", () => {
  const own = { ...first, id: "mine-1", title: "Mine" };

  it("open like the app's problems, and a new version starts afresh", () => {
    workspace().openOwnProblem(own);
    expect(workspace().open).toBe("mine-1");
    designs().addNode("cache");
    workspace().markSolved("mine-1");

    workspace().openOwnProblem({ ...own, title: "Better", startingDesign: second.startingDesign });
    expect(workspace().open).toBe("mine-1");
    expect(findPhasedProblem("mine-1", 0)?.title).toBe("Better");
    expect(designs().design).toEqual(second.startingDesign);
    expect(workspace().solved).toEqual([]);
    expect(useOwnProblems.getState().problems).toHaveLength(1);
  });

  it("keep the design built so far when the same problem is opened again", () => {
    workspace().openOwnProblem(own);
    designs().addNode("cache");
    workspace().markSolved("mine-1");
    const built = designs().design;
    workspace().openSandbox();
    expect(workspace().forgetsWork(own)).toBe(false);
    expect(workspace().forgetsWork({ ...own, title: "Better" })).toBe(true);
    workspace().openOwnProblem(structuredClone(own));
    expect(designs().design).toEqual(built);
    expect(workspace().solved).toEqual(["mine-1"]);
  });

  it("leave nothing behind when removed, and removing the open one goes back to the sandbox", () => {
    workspace().openOwnProblem(own);
    workspace().chooseProblem();
    workspace().removeOwnProblem("mine-1");
    expect(workspace()).toMatchObject({ open: SANDBOX, choosing: "problem" });
    expect(workspace().drafts["mine-1"]).toBeUndefined();
    expect(findPhasedProblem("mine-1", 0)).toBeUndefined();
    expect(designs().design).toEqual(twoServers);
  });
});

describe("workspace", () => {
  it("opens a problem at its starting design, with no undo history from before", () => {
    designs().addNode("server");
    workspace().openProblem(first.id);
    expect(workspace().open).toBe(first.id);
    expect(designs().design).toBe(first.startingDesign);
    expect(designs().past).toEqual([]);
  });

  it("keeps the sandbox's design and each problem's design apart", () => {
    designs().addNode("cache");
    const sandboxDesign = designs().design;

    workspace().openProblem(first.id);
    designs().addNode("server");
    const firstDraft = designs().design;

    workspace().openProblem(second.id);
    expect(designs().design).toBe(second.startingDesign);

    workspace().openProblem(first.id);
    expect(designs().design).toEqual(firstDraft);

    workspace().openSandbox();
    expect(designs().design).toEqual(sandboxDesign);
  });

  it("shows the problem list without leaving the open design", () => {
    workspace().openProblem(first.id);
    workspace().chooseProblem();
    expect(workspace().choosing).toBe("problem");
    expect(workspace().open).toBe(first.id);
    workspace().openProblem(first.id);
    expect(workspace().choosing).toBeUndefined();
  });

  it("remembers solved problems once", () => {
    workspace().markSolved(first.id);
    workspace().markSolved(first.id);
    expect(workspace().solved).toEqual([first.id]);
  });
});

describe("the first-visit greeting", () => {
  it("shows in the sandbox until it is closed", () => {
    expect(isFirstVisit(workspace())).toBe(true);
    workspace().dismissWelcome();
    expect(isFirstVisit(workspace())).toBe(false);
  });

  it("does not come back after a lesson or problem was opened", () => {
    workspace().openLesson(lesson.id);
    expect(isFirstVisit(workspace())).toBe(false);
    workspace().openSandbox();
    expect(isFirstVisit(workspace())).toBe(false);
  });

  it("makes way for the lists", () => {
    workspace().chooseProblem();
    expect(isFirstVisit(workspace())).toBe(false);
  });
});

describe("designForSlot", () => {
  it("keeps a restored design that fits the open slot", () => {
    expect(designForSlot(SANDBOX, twoServers, {}, false)).toBeUndefined();
    expect(designForSlot(first.id, first.startingDesign, {}, false)).toBeUndefined();
  });

  it("shows the sandbox's own draft after a missing problem fell back to the sandbox", () => {
    const sandboxDraft = second.startingDesign;
    expect(designForSlot(SANDBOX, first.startingDesign, { [SANDBOX]: sandboxDraft }, true)).toEqual(
      sandboxDraft,
    );
    expect(designForSlot(SANDBOX, first.startingDesign, {}, true)).toBe(twoServers);
  });

  it("keeps a design whose only fault is its work times, with the problem's times", () => {
    const worker = PROBLEMS.find((p) => p.id.startsWith("found-09"))!;
    const own = worker.startingDesign.nodes.find((n) => n.type === "worker")!;
    if (own.type !== "worker") throw new Error("expected a worker");
    const added = { ...own, id: "extra", cores: 7 };
    const quick = { kind: "constant" as const, ms: 1 };
    const nodes = worker.startingDesign.nodes;
    const saved = { ...worker.startingDesign, nodes: [...nodes, { ...added, serviceTime: quick }] };
    const corrected = { ...worker.startingDesign, nodes: [...nodes, added] };
    expect(designForSlot(worker.id, saved, {}, false)).toEqual(corrected);
    useWorkspaceStore.setState({ drafts: { [worker.id]: saved } });
    workspace().openProblem(worker.id);
    expect(designs().design).toEqual(corrected);
  });

  it("replaces a design that breaks the open problem's rules with the problem's own", () => {
    // The default sandbox design lacks the problem's locked nodes, as after a failed restore.
    expect(designForSlot(second.id, twoServers, {}, false)).toBe(second.startingDesign);
  });
});

describe("opening the sandbox without a saved draft", () => {
  it("shows the default design, not the problem that was open", () => {
    workspace().openProblem(first.id);
    useWorkspaceStore.setState({ drafts: {} });
    workspace().openSandbox();
    expect(designs().design).toBe(twoServers);
  });
});

describe("lessons", () => {
  it("opens a lesson at its starting design and keeps its draft apart", () => {
    workspace().openLesson(lesson.id);
    expect(workspace().open).toBe(lessonSlot(lesson.id));
    expect(designs().design).toBe(lesson.startingDesign);
    designs().addNode("server");
    const draft = designs().design;

    workspace().openSandbox();
    workspace().openLesson(lesson.id);
    expect(designs().design).toEqual(draft);
  });

  it("remembers the step shown and the steps done, each once", () => {
    workspace().showStep(lesson.id, 2);
    workspace().markStepDone(lesson.id, 1);
    workspace().markStepDone(lesson.id, 1);
    expect(workspace().progress[lesson.id]).toEqual({ step: 2, reached: 2, done: [1] });
    workspace().showStep(lesson.id, 1);
    expect(workspace().progress[lesson.id]).toMatchObject({ step: 1, reached: 2 });
  });

  it("starts a lesson over from its first step and starting design", () => {
    workspace().openLesson(lesson.id);
    designs().addNode("server");
    workspace().showStep(lesson.id, 2);
    workspace().markStepDone(lesson.id, 0);
    workspace().restartLesson(lesson.id);
    expect(workspace().progress[lesson.id]).toEqual({ step: 0, reached: 0, done: [] });
    expect(designs().design).toBe(lesson.startingDesign);
  });

  it("shows the lesson list without leaving the open lesson", () => {
    workspace().openLesson(lesson.id);
    workspace().chooseLesson();
    expect(workspace().choosing).toBe("lesson");
    expect(workspace().open).toBe(lessonSlot(lesson.id));
  });

  it("starts a problem's guide when its first step is shown, and forgets it when closed", () => {
    workspace().showStep(first.id, 0);
    expect(workspace().progress[first.id]).toEqual({ step: 0, reached: 0, done: [] });
    workspace().closeGuide(first.id);
    expect(workspace().progress[first.id]).toBeUndefined();
  });

  it("marks a lesson finished by hand, and unmarks it, without touching its progress", () => {
    workspace().openLesson(lesson.id);
    workspace().markStepDone(lesson.id, 0);
    workspace().toggleFinished(lesson.id);
    expect(workspace().finished).toEqual([lesson.id]);
    workspace().toggleFinished(lesson.id);
    expect(workspace().finished).toEqual([]);
    expect(workspace().progress[lesson.id]?.done).toEqual([0]);
  });

  it("remembers the lesson last worked on, not one only looked into", () => {
    const [a, b, c] = LESSONS as [typeof lesson, typeof lesson, typeof lesson];
    workspace().openLesson(a.id);
    workspace().markStepDone(a.id, 0);
    workspace().openLesson(b.id);
    workspace().showStep(b.id, 1);
    workspace().openLesson(c.id);
    expect(workspace().lastLesson).toBe(b.id);
    // Going back to one under way counts; a problem's guide does not.
    workspace().openLesson(a.id);
    workspace().showStep(first.id, 1);
    expect(workspace().lastLesson).toBe(a.id);
  });

  it("keeps any restored design for a lesson, which has no rules", () => {
    expect(designForSlot(lessonSlot(lesson.id), twoServers, {}, false)).toBeUndefined();
  });
});

describe("phases", () => {
  const phased = PROBLEMS.find((p) => p.phases.length > 0)!;
  const users = () => designs().design.nodes.find((n) => n.type === "clients");

  it("starts a problem in its first phase", () => {
    workspace().openProblem(phased.id);
    expect(workspace().phases[phased.id] ?? 0).toBe(0);
  });

  it("moves to the next phase with its traffic, keeping the design built so far", () => {
    workspace().openProblem(phased.id);
    designs().addNode("server");
    workspace().advancePhase(phased.id);
    expect(workspace().phases[phased.id]).toBe(1);
    const rates = phased.phases[0]!.traffic;
    for (const [id, rate] of Object.entries(rates))
      expect(designs().design.nodes.find((n) => n.id === id)).toMatchObject({ requestsPerSecond: rate });
    expect(designs().design.nodes.some((n) => n.id === "server-1")).toBe(true);
    expect(users()).toBeDefined();
  });

  it("cannot undo back into the previous phase's traffic", () => {
    workspace().openProblem(phased.id);
    designs().addNode("server");
    workspace().advancePhase(phased.id);
    expect(designs().past).toEqual([]);
  });

  it("starts a later phase from the design brought into it", () => {
    workspace().openProblem(phased.id);
    designs().addNode("server");
    workspace().advancePhase(phased.id);
    const brought = designs().design;
    designs().addNode("cache");
    expect(findPhasedProblem(phased.id, 1)?.startingDesign).toEqual(brought);
  });

  it("starts the problem over from its first phase", () => {
    workspace().openProblem(phased.id);
    workspace().advancePhase(phased.id);
    workspace().restartProblem(phased.id);
    expect(workspace().phases[phased.id] ?? 0).toBe(0);
    expect(designs().design).toEqual(phased.startingDesign);
    expect(findPhasedProblem(phased.id, 0)?.phaseIndex).toBe(0);
  });

  it("goes no further than the last phase", () => {
    workspace().openProblem(phased.id);
    for (let i = 0; i < phased.phases.length + 3; i++) workspace().advancePhase(phased.id);
    expect(workspace().phases[phased.id]).toBe(phased.phases.length);
  });
});
