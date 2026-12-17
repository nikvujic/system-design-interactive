/**
 * What a quorum setting guarantees, for data copied to `n` replicas where a write waits for `w` of
 * them to confirm and a read asks `r` of them and takes the newest answer.
 */
export interface QuorumOutcome {
  /** Replicas a read is sure to share with the latest write, in the worst case. */
  overlap: number;
  /** Whether every read is sure to reach at least one replica holding the latest write. */
  readsSeeLatestWrite: boolean;
  /** Replicas that can be down while writes still succeed, and while reads still succeed. */
  writesSurvive: number;
  readsSurvive: number;
}

export function quorum(n: number, w: number, r: number): QuorumOutcome {
  // The write reaches `w` replicas and the read `r`; with `n` in all, at least `w + r - n` are in both.
  const overlap = Math.max(0, w + r - n);
  return { overlap, readsSeeLatestWrite: overlap > 0, writesSurvive: n - w, readsSurvive: n - r };
}
