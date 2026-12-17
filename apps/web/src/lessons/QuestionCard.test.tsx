// @vitest-environment jsdom
import type { Question } from "@sdi/schema";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuestionCard } from "./QuestionCard";

afterEach(cleanup);

const question: Question = {
  prompt: "Which structure suits a write-heavy workload?",
  options: [
    { text: "A B-tree", correct: false, explanation: "It rewrites pages in place on every update." },
    { text: "An LSM tree", correct: true, explanation: "It turns writes into sequential appends." },
  ],
};

describe("QuestionCard", () => {
  it("explains a wrong answer without completing the step", () => {
    const onCorrect = vi.fn();
    render(<QuestionCard question={question} done={false} onCorrect={onCorrect} />);
    fireEvent.click(screen.getByRole("button", { name: "A B-tree" }));
    expect(screen.getByText(/rewrites pages in place/)).toBeTruthy();
    expect(onCorrect).not.toHaveBeenCalled();
  });

  it("completes the step on a correct answer and explains it", () => {
    const onCorrect = vi.fn();
    render(<QuestionCard question={question} done={false} onCorrect={onCorrect} />);
    fireEvent.click(screen.getByRole("button", { name: "An LSM tree" }));
    expect(onCorrect).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/sequential appends/)).toBeTruthy();
  });

  it("shows the correct answer when coming back to a finished step", () => {
    render(<QuestionCard question={question} done={true} onCorrect={() => {}} />);
    expect(screen.getByText(/sequential appends/)).toBeTruthy();
    expect(screen.queryByText(/rewrites pages in place/)).toBeNull();
  });
});
