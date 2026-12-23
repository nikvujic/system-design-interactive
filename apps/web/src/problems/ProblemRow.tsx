import { PROBLEMS } from "@sdi/content";
import type { Problem } from "@sdi/schema";
import { conceptList } from "../learn/concept-name";
import { Icon } from "../ui/Icon";
import { useWorkspaceStore } from "./workspace-store";

/** One problem in the list, with whether it is solved; clicking it opens it. */
export function ProblemRow({ problem }: { problem: Problem }) {
  const done = useWorkspaceStore((state) => state.solved.includes(problem.id));
  const phase = useWorkspaceStore((state) => state.phases[problem.id] ?? 0);
  return (
    <button
      type="button"
      className="problem-item"
      onClick={() => useWorkspaceStore.getState().openProblem(problem.id)}
    >
      <span className={done ? "problem-number done" : "problem-number"}>
        {done ? (
          <Icon name="check" small />
        ) : PROBLEMS.includes(problem) ? (
          PROBLEMS.indexOf(problem) + 1
        ) : (
          <Icon name="file" small />
        )}
      </span>
      <span>
        <span className="pal-name" style={{ display: "block" }}>
          {problem.title}
        </span>
        <span className="pal-desc">
          Difficulty {problem.difficulty} of 10 ·{" "}
          {problem.phases.length > 0 &&
            `${problem.phases.length + 1} phases${phase > 0 ? `, on phase ${phase + 1}` : ""} · `}
          {conceptList(problem.concepts)}
        </span>
      </span>
    </button>
  );
}
