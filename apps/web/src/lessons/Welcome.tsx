import { LESSONS, PROBLEMS } from "@sdi/content";
import type { Design } from "@sdi/schema";
import { useEffect, useState } from "react";
import { twoServers } from "../examples";
import { isFirstVisit, useWorkspaceStore } from "../problems/workspace-store";
import { Icon } from "../ui/Icon";

/**
 * Whether to show the greeting: on a first visit, while the design is still the untouched example. Any
 * change to it, or a design of their own from an earlier visit, means they have begun, for good.
 */
export function useGreeting(design: Design): boolean {
  const firstVisit = useWorkspaceStore(isFirstVisit);
  // A reloaded example is an equal copy, not the same object.
  const untouched = design === twoServers || JSON.stringify(design) === JSON.stringify(twoServers);
  useEffect(() => {
    if (firstVisit && !untouched) useWorkspaceStore.getState().dismissWelcome();
  }, [firstVisit, untouched]);
  return firstVisit && untouched;
}

/**
 * Greets a first visit over the sandbox's example, with the ways to begin. While a
 * component is being dragged, the pointer goes through it, so it can be dropped on the canvas behind.
 */
export function Welcome() {
  const { openLesson, openProblem, dismissWelcome } = useWorkspaceStore.getState();
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const start = () => setDragging(true);
    const end = () => setDragging(false);
    window.addEventListener("dragstart", start);
    window.addEventListener("dragend", end);
    return () => {
      window.removeEventListener("dragstart", start);
      window.removeEventListener("dragend", end);
    };
  }, []);
  return (
    <section className={dragging ? "welcome letting-through" : "welcome"} aria-labelledby="welcome-title">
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
