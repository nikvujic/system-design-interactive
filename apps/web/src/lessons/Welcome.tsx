import { LESSONS, PROBLEMS } from "@sdi/content";
import { useWorkspaceStore } from "../problems/workspace-store";
import { Icon } from "../ui/Icon";

/**
 * Greets a first visit over the sandbox's example, with the ways to begin. It goes away for good once
 * the visitor picks one, and does not block the canvas behind it.
 */
export function Welcome() {
  const { openLesson, openProblem, dismissWelcome } = useWorkspaceStore.getState();
  return (
    <section className="welcome" aria-labelledby="welcome-title">
      <h2 id="welcome-title" className="brief-title">
        Learn system design by building
      </h2>
      <p className="brief-text">
        Put servers, databases and caches together, send traffic through them, and watch what holds and what
        breaks.
      </p>
      <div className="welcome-ways">
        <button type="button" className="btn btn-primary" onClick={() => openLesson(LESSONS[0]!.id)}>
          <Icon name="book" small /> Start with the first lesson
        </button>
        <button type="button" className="btn" onClick={() => openProblem(PROBLEMS[0]!.id)}>
          <Icon name="play" small /> Try a problem
        </button>
        <button type="button" className="btn btn-ghost" onClick={dismissWelcome}>
          Look around
        </button>
      </div>
      <p className="hint">
        New to this? The {LESSONS.length} lessons start from zero. Everything stays on this device; there is
        no account.
      </p>
    </section>
  );
}
