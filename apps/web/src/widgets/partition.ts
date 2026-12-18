/** What a replicated system does during a partition: refuse to stay consistent, or answer to stay available. */
export type PartitionChoice = "consistent" | "available";

/** How many of the replicas there are; the partition puts some on the left and the rest on the right. */
export const REPLICAS = 5;

/**
 * Two customers, one on each side of a partition, try to book the last seat at the same moment.
 * Staying consistent, a side may accept only if it holds a majority of the replicas, so at most one
 * side can. Staying available, each side accepts on its own. `bookings` is how many seats were sold.
 */
export function bookDuringPartition(
  choice: PartitionChoice,
  leftReplicas: number,
): { left: boolean; right: boolean; bookings: number } {
  const majority = (count: number) => count > REPLICAS / 2;
  const left = choice === "available" || majority(leftReplicas);
  const right = choice === "available" || majority(REPLICAS - leftReplicas);
  return { left, right, bookings: Number(left) + Number(right) };
}
