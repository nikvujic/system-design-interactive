/** How long a write waits for followers before it is confirmed to the client. */
export type ReplicationMode = "async" | "semiSync" | "sync";

export interface ReplicatedWrite {
  /** When the client is told the write succeeded, in ms after it was sent. */
  confirmedAtMs: number;
  /** When each follower has applied it. */
  appliedAtMs: number[];
}

/**
 * One write through a leader with followers that apply it `lagsMs` after the leader commits:
 * asynchronous replication confirms once the leader has it, semi-synchronous once the first follower
 * has it too, and synchronous once every follower has.
 */
export function replicate(
  mode: ReplicationMode,
  lagsMs: readonly number[],
  leaderCommitMs: number,
): ReplicatedWrite {
  const appliedAtMs = lagsMs.map((lag) => leaderCommitMs + lag);
  const confirmedAtMs =
    mode === "async"
      ? leaderCommitMs
      : mode === "semiSync"
        ? Math.min(...appliedAtMs)
        : Math.max(...appliedAtMs);
  return { confirmedAtMs, appliedAtMs };
}

/** The followers that would still return the old data to a read made `readAfterMs` after confirmation. */
export function staleFollowers(write: ReplicatedWrite, readAfterMs: number): number[] {
  const readAt = write.confirmedAtMs + readAfterMs;
  return write.appliedAtMs.flatMap((applied, i) => (applied > readAt ? [i] : []));
}
