import type { Question } from "@sdi/schema";
import { useState } from "react";
import { Icon } from "../ui/Icon";
import { RichText } from "../ui/RichText";
import { optionOrder } from "./option-order";

/**
 * A step's question: the options as buttons. Each choice shows why it is right or wrong; a wrong one
 * can be followed by another try, and a correct one completes the step. Once the step is done, the
 * correct answers are shown with their explanations.
 */
export function QuestionCard({
  question,
  done,
  onCorrect,
}: {
  question: Question;
  done: boolean;
  onCorrect: () => void;
}) {
  const [chosen, setChosen] = useState<number[]>([]);
  const shown = (i: number) => chosen.includes(i) || (done && question.options[i]!.correct);
  return (
    <div className={done ? "lesson-task done" : "lesson-task"}>
      <span className="caption">
        {done ? (
          <>
            <Icon name="check" small /> Done
          </>
        ) : (
          "Your turn"
        )}
      </span>
      <RichText text={question.prompt} />
      <ul className="question-options">
        {optionOrder(question).map((i) => {
          const option = question.options[i]!;
          return (
            <li key={option.text}>
              <button
                type="button"
                className={`question-option${shown(i) ? (option.correct ? " right" : " wrong") : ""}`}
                aria-pressed={chosen.includes(i)}
                onClick={() => {
                  if (!chosen.includes(i)) setChosen([...chosen, i]);
                  if (option.correct && !done) onCorrect();
                }}
              >
                <RichText text={option.text} inline />
              </button>
              {shown(i) && (
                <p className={option.correct ? "question-why right" : "question-why wrong"} role="status">
                  <b>{option.correct ? "Right. " : "Not quite. "}</b>
                  <RichText text={option.explanation} inline />
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
