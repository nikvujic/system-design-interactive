import type { ReactNode } from "react";

/** A part of the lesson or problem list under a heading that folds it, with how much of it is done. */
export function ListGroup({
  id,
  title,
  done,
  of,
  startsOpen,
  children,
}: {
  id: string;
  title: string;
  done: number;
  of: number;
  /** Read once, by the caller, so finishing something does not fold the list under the pointer. */
  startsOpen: boolean;
  children: ReactNode;
}) {
  return (
    <details id={id} className="list-group" open={startsOpen}>
      <summary>
        <h3 className="caption">{title}</h3>
        {of > 0 && (
          <span className="caption faint">
            {done} of {of}
          </span>
        )}
      </summary>
      <ol className="problem-list">{children}</ol>
    </details>
  );
}
