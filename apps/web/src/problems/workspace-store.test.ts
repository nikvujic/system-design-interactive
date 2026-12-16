import { PROBLEMS } from "@sdi/content";
import { beforeEach, describe, expect, it } from "vitest";
import { useDesignStore } from "../design/design-store";
import { twoServers } from "../examples";
import { SANDBOX, useWorkspaceStore } from "./workspace-store";

const workspace = () => useWorkspaceStore.getState();
const designs = () => useDesignStore.getState();
const [first, second] = PROBLEMS as [(typeof PROBLEMS)[number], (typeof PROBLEMS)[number]];

beforeEach(() => {
  useWorkspaceStore.setState({ open: SANDBOX, choosingProblem: false, drafts: {}, solved: [] });
  designs().replaceDesign(twoServers);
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
    expect(workspace().choosingProblem).toBe(true);
    expect(workspace().open).toBe(first.id);
    workspace().openProblem(first.id);
    expect(workspace().choosingProblem).toBe(false);
  });

  it("remembers solved problems once", () => {
    workspace().markSolved(first.id);
    workspace().markSolved(first.id);
    expect(workspace().solved).toEqual([first.id]);
  });
});
