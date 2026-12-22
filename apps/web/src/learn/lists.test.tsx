// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LessonList } from "../lessons/LessonPanel";
import { ProblemList } from "../problems/ProblemPanel";
import { useWorkspaceStore } from "../problems/workspace-store";

beforeEach(() => useWorkspaceStore.setState({ finished: [], solved: [], progress: {}, choosing: "lesson" }));
afterEach(cleanup);

const search = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("searchbox", { name }), { target: { value } });
const openGroups = () =>
  [...document.querySelectorAll("details")].filter((group) => group.open).map((group) => group.id);

describe("the lesson list", () => {
  it("opens the level the learner is on and folds the others", () => {
    useWorkspaceStore.setState({
      finished: ["lesson-01-capacity", "lesson-02-latency", "lesson-04-bottlenecks"],
    });
    const { unmount } = render(<LessonList />);
    expect(openGroups()).toHaveLength(1);
    unmount();
    useWorkspaceStore.setState({ finished: [] });
    render(<LessonList />);
    expect(openGroups()).toEqual(["lessons-level-1"]);
  });

  it("lists the best match first, with the problems on the same topic after the lessons", () => {
    render(<LessonList />);
    search("Search lessons", "caching");
    expect(document.querySelector("details")).toBeNull();
    const titles = [...document.querySelectorAll(".pal-name")].map((name) => name.textContent);
    expect(titles[0]).toMatch(/caching/i);
    const problems = screen.getByRole("region", { name: "Problems that match" });
    fireEvent.click(within(problems).getAllByRole("button")[0]!);
    expect(useWorkspaceStore.getState().choosing).toBeUndefined();
  });
});

describe("the problem list", () => {
  it("groups problems by difficulty and opens the group with the suggested one", () => {
    useWorkspaceStore.setState({ finished: ["lesson-70-server-crashes"] });
    render(<ProblemList />);
    expect(screen.getByRole("button", { name: /Try next: \d+\. A data center fails/ })).toBeTruthy();
    expect(openGroups()).toEqual(["problems-medium"]);
  });

  it("offers matching lessons beside the problems found", () => {
    render(<ProblemList />);
    search("Search problems", "sharding");
    expect(screen.getByRole("region", { name: "Lessons that match" })).toBeTruthy();
  });
});
