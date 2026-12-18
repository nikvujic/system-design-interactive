import { useState } from "react";
import { type Change, loadTwoPages, type Method, PAGE_SIZE, rowsRead } from "./pagination";

const METHODS: { id: Method; label: string }[] = [
  { id: "offset", label: `Offset: page 2 is "skip ${PAGE_SIZE}, take ${PAGE_SIZE}"` },
  { id: "cursor", label: `Cursor: page 2 is "${PAGE_SIZE} posts older than the last one shown"` },
];
const CHANGES: { id: Change; label: string }[] = [
  { id: "none", label: "Nothing" },
  { id: "newPosts", label: "Two new posts arrive" },
  { id: "deleted", label: "Post 18 is deleted" },
];

/** Two pages of a newest-first feed, with a change in between, under offset or cursor pagination. */
export function PaginationWidget() {
  const [method, setMethod] = useState<Method>("offset");
  const [change, setChange] = useState<Change>("newPosts");
  const pages = loadTwoPages(method, change);
  const page = (name: string, posts: number[]) => (
    <div className="pagination-page">
      <span className="caption pagination-name">{name}</span>
      <ol className="pagination-posts">
        {posts.map((post) => (
          <li
            key={post}
            className={pages.repeated.includes(post) && name === "Page 2" ? "repeated" : undefined}
          >
            {post}
          </li>
        ))}
      </ol>
    </div>
  );
  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">How the app asks for page 2</legend>
        {METHODS.map((option) => (
          <label key={option.id} className="widget-check">
            <input
              type="radio"
              name="pagination-method"
              checked={method === option.id}
              onChange={() => setMethod(option.id)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <div className="geo-places">
        <span className="caption">Before page 2 loads</span>
        {CHANGES.map((option) => (
          <button
            key={option.id}
            type="button"
            className="btn"
            aria-pressed={change === option.id}
            onClick={() => setChange(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {page("Page 1", pages.first)}
      {page("Page 2", pages.second)}
      <p
        className={`widget-verdict ${pages.repeated.length + pages.skipped.length > 0 ? "bad" : "ok"}`}
        role="status"
      >
        {pages.repeated.length > 0
          ? `Posts ${pages.repeated.join(" and ")} appear twice.`
          : pages.skipped.length > 0
            ? `Post ${pages.skipped.join(", ")} is never shown.`
            : "Page 2 continues exactly where page 1 ended."}
      </p>
      <p className="hint">
        Page 1,000 reads {rowsRead(method, 1000).toLocaleString("en-US")} rows to show {PAGE_SIZE}
        {method === "offset"
          ? ", throwing away every row before it."
          : ", starting from the cursor in an index."}
      </p>
    </div>
  );
}
