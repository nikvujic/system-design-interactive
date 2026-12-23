/** One machine of the cluster: whether it runs, its log, and the term of the leader it last heard from. */
export interface Machine {
  up: boolean;
  log: string[];
  term: number;
}

/** A cluster that keeps one log on several machines through a leader. */
export interface Cluster {
  machines: Machine[];
  /** The leader's index, or `undefined` when there is none. */
  leader: number | undefined;
  /** Counts elections; each leader has its own. */
  term: number;
  /** Writes in the order users made them. */
  written: string[];
  /** Writes confirmed to users: on a majority of machines, in log order. */
  confirmed: string[];
}

export const MACHINES = 5;
/** More than half of the machines. */
export const MAJORITY = Math.floor(MACHINES / 2) + 1;

/** A new cluster, with the first machine leading and nothing written. */
export function newCluster(): Cluster {
  const machines = Array.from({ length: MACHINES }, () => ({ up: true, log: [], term: 1 }));
  return { machines, leader: 0, term: 1, written: [], confirmed: [] };
}

export const running = (cluster: Cluster) => cluster.machines.filter((machine) => machine.up).length;

/** A user writes: the leader adds it to its own log only. Without a leader nobody takes it. */
export function write(cluster: Cluster): Cluster {
  const { leader, written } = cluster;
  if (leader === undefined) return cluster;
  const value = String.fromCharCode("A".charCodeAt(0) + (written.length % 26));
  const machines = cluster.machines.map((machine, i) =>
    i === leader ? { ...machine, log: [...machine.log, value] } : machine,
  );
  return { ...cluster, machines, written: [...written, value] };
}

/**
 * The leader sends its log to every running machine, which replaces whatever differs. Once a majority has it,
 * everything in it is confirmed.
 */
export function copy(cluster: Cluster): Cluster {
  const { leader, term } = cluster;
  if (leader === undefined) return cluster;
  const { log } = cluster.machines[leader]!;
  const machines = cluster.machines.map((machine) => (machine.up ? { ...machine, log, term } : machine));
  return { ...cluster, machines, confirmed: running(cluster) >= MAJORITY ? log : cluster.confirmed };
}

/** Stops a machine, or starts it again with the log it had. A leader that stops leads no more. */
export function toggle(cluster: Cluster, index: number): Cluster {
  const machines = cluster.machines.map((machine, i) =>
    i === index ? { ...machine, up: !machine.up } : machine,
  );
  return { ...cluster, machines, leader: cluster.leader === index ? undefined : cluster.leader };
}

/**
 * Elects a leader when there is none and a majority runs. Machines vote only for one whose log is at least as
 * recent as their own, so the one that heard from the latest leader wins, and among those the longest log.
 */
export function elect(cluster: Cluster): Cluster {
  if (cluster.leader !== undefined || running(cluster) < MAJORITY) return cluster;
  let leader: number | undefined;
  cluster.machines.forEach((machine, i) => {
    if (!machine.up) return;
    const best = leader === undefined ? undefined : cluster.machines[leader]!;
    const newer = !best || machine.term > best.term;
    if (newer || (machine.term === best.term && machine.log.length > best.log.length)) leader = i;
  });
  const term = cluster.term + 1;
  const machines = cluster.machines.map((machine, i) => (i === leader ? { ...machine, term } : machine));
  return { ...cluster, machines, leader, term };
}

/** Writes that were never confirmed and that the leader does not have: gone for good once it copies its log. */
export function dropped(cluster: Cluster): string[] {
  if (cluster.leader === undefined) return [];
  const { log } = cluster.machines[cluster.leader]!;
  return cluster.written.filter((value) => !log.includes(value));
}
