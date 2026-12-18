import { useState } from "react";
import { POSTS, search } from "./inverted-index";

const QUERIES = ["coffee", "long run", "old phone", "new coffee"];

/** Six posts, an inverted index over their words, and a query answered from the index. */
export function InvertedIndexWidget() {
  const [query, setQuery] = useState("long run");
  const result = search(query);
  return (
    <div className="widget">
      <div className="geo-places">
        <span className="caption">Search for</span>
        {QUERIES.map((q) => (
          <button
            key={q}
            type="button"
            className="btn"
            aria-pressed={query === q}
            onClick={() => setQuery(q)}
          >
            {q}
          </button>
        ))}
        <input
          className="input"
          type="search"
          aria-label="Search words"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <ol className="index-posts">
        {POSTS.map((post, i) => (
          <li key={post} className={result.matches.includes(i) ? "match" : undefined}>
            <span className="mono faint">{i + 1}</span> {post}
          </li>
        ))}
      </ol>
      <div className="figure-table">
        <table>
          <tbody>
            {result.postings.map((p) => (
              <tr key={p.word}>
                <th scope="row">"{p.word}"</th>
                <td className="mono">
                  {p.posts.length === 0 ? "no posts" : `posts ${p.posts.map((n) => n + 1).join(", ")}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={`widget-verdict ${result.matches.length > 0 ? "ok" : "bad"}`} role="status">
        {result.matches.length === 0
          ? "No post has every word."
          : `Found post${result.matches.length === 1 ? "" : "s"} ${result.matches.map((n) => n + 1).join(", ")} by reading ${result.indexReads} index entries; a scan reads all ${result.scanReads} posts.`}
      </p>
    </div>
  );
}
