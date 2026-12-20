import { LESSONS } from "@sdi/content";
import { Icon } from "../ui/Icon";
import { useWorkspaceStore } from "./workspace-store";

/** The lessons that teach what a problem needs, each opening where it was left. The problem keeps its design. */
export function HelpfulLessons({ ids }: { ids: readonly string[] }) {
  const lessons = ids.flatMap((id) => LESSONS.find((lesson) => lesson.id === id) ?? []);
  if (lessons.length === 0) return null;
  return (
    <div className="related">
      <span className="caption">Lessons that help</span>
      {lessons.map((lesson) => (
        <button
          key={lesson.id}
          type="button"
          className="link-button learn"
          onClick={() => useWorkspaceStore.getState().openLesson(lesson.id)}
        >
          <Icon name="book" small /> {lesson.title}
        </button>
      ))}
    </div>
  );
}
