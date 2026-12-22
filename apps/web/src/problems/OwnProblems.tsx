import type { Problem } from "@sdi/schema";
import { useMemo, useRef, useState } from "react";
import { ListGroup } from "../learn/ListGroup";
import { Icon } from "../ui/Icon";
import { draftFromProblem, hasContent, makes } from "./author-problem";
import { useOwnProblems } from "./own-problems";
import { ProblemRow } from "./ProblemRow";
import { downloadProblem, readProblemFile } from "./problem-files";
import { useWorkspaceStore } from "./workspace-store";

/** The part of the problem list for problems made in the Sandbox or opened from a file. */
export function OwnProblems() {
  const problems = useOwnProblems((state) => state.problems);
  const solved = useWorkspaceStore((state) => state.solved);
  const input = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [startsOpen] = useState(problems.length > 0);
  /** The problem whose removal was asked for once; it cannot be undone, so it takes a second click. */
  const [removing, setRemoving] = useState<string>();
  /** A file with a new version of a problem already worked on, which opens only if the learner agrees. */
  const [replacement, setReplacement] = useState<Problem>();
  const { forgetsWork, openOwnProblem } = useWorkspaceStore.getState();
  const open = async (file: File) => {
    const result = readProblemFile(await file.text());
    if (result.ok && forgetsWork(result.problem)) setReplacement(result.problem);
    else if (result.ok) openOwnProblem(result.problem);
    else setErrors([`${file.name} could not be opened:`, ...result.errors]);
  };
  return (
    <ListGroup
      id="problems-own"
      title="Your problems"
      done={problems.filter(({ id }) => solved.includes(id)).length}
      of={problems.length}
      startsOpen={startsOpen}
    >
      {problems.map((problem) => (
        <li key={problem.id} className="own-problem">
          <ProblemRow problem={problem} />
          <EditButton problem={problem} />
          <button
            type="button"
            className="icon-btn"
            aria-label={`Save ${problem.title} as a file`}
            title="Save as a file"
            onClick={() => downloadProblem(problem)}
          >
            <Icon name="download" small />
          </button>
          <button
            type="button"
            className={removing === problem.id ? "btn btn-danger" : "icon-btn"}
            aria-label={
              removing === problem.id ? `Remove ${problem.title} for good` : `Remove ${problem.title}`
            }
            title="Remove the problem and your design for it"
            onBlur={() => setRemoving(undefined)}
            onClick={() => {
              if (removing === problem.id) useWorkspaceStore.getState().removeOwnProblem(problem.id);
              else setRemoving(problem.id);
            }}
          >
            {removing === problem.id ? "Remove?" : <Icon name="trash" small />}
          </button>
        </li>
      ))}
      <li className="own-problems-open">
        <p className="hint">
          Make a problem from a design with "Make a problem" in the Sandbox, or open one from a file.
        </p>
        <button type="button" className="btn" onClick={() => input.current?.click()}>
          <Icon name="upload" small /> Open a problem file
        </button>
        <input
          ref={input}
          type="file"
          aria-label="Problem file to open"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            setErrors([]);
            setReplacement(undefined);
            if (file) void open(file);
            // Allow opening the same file again.
            event.target.value = "";
          }}
        />
        {replacement && (
          <div role="alert" className="hint">
            <p>
              The file has another version of “{replacement.title}”. Opening it replaces the one in the list,
              with the design you built for it.
            </p>
            <button type="button" className="btn" onClick={() => openOwnProblem(replacement)}>
              Replace and open
            </button>{" "}
            <button type="button" className="btn btn-ghost" onClick={() => setReplacement(undefined)}>
              Keep the old one
            </button>
          </div>
        )}
        {errors.length > 0 && (
          <ul role="alert" className="field-error">
            {errors.slice(0, 6).map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        )}
      </li>
    </ListGroup>
  );
}

/**
 * Opens a problem in the Sandbox's form, for one the form can hold. When the form has another problem that is
 * not in the list, it takes a second click, since that one is lost.
 */
function EditButton({ problem }: { problem: Problem }) {
  const draft = useMemo(() => draftFromProblem(problem), [problem]);
  const [asking, setAsking] = useState(false);
  if (!draft) return null;
  const edit = () => {
    const { draft: current, problems, edit } = useOwnProblems.getState();
    const loses = hasContent(current) && !problems.some((listed) => makes(current, listed));
    if (loses && !asking) {
      setAsking(true);
      return;
    }
    useWorkspaceStore.getState().openSandbox();
    edit(draft);
  };
  return (
    <button
      type="button"
      className={asking ? "btn" : "icon-btn"}
      aria-label={asking ? `Edit ${problem.title} and lose the unfinished one` : `Edit ${problem.title}`}
      title={asking ? "The form holds a problem that is not in the list, which this replaces" : "Edit"}
      onBlur={() => setAsking(false)}
      onClick={edit}
    >
      {asking ? "Replace draft?" : <Icon name="edit" small />}
    </button>
  );
}
