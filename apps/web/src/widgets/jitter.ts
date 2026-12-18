/**
 * Scheduled jobs that all ask to run at the top of the hour. Without jitter they all start in the
 * same second, and the workers must cover that peak; a random delay of up to `spreadSeconds` spreads
 * the same jobs out, and the peak shrinks to a fraction.
 */
export const JOBS = 1_200;
/** Each job keeps a worker busy for this long. */
export const JOB_SECONDS = 2;
export const WINDOW_SECONDS = 60;

/** The same evenly spread pseudo-random fractions every time, one per job. */
function fractions(): number[] {
  let state = 12345;
  return Array.from({ length: JOBS }, () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state / 2 ** 32;
  });
}
const RANDOM = fractions();

export interface Schedule {
  /** Jobs starting in each second of the first minute. */
  startsPerSecond: number[];
  peakStarts: number;
  /** The most jobs running at once: the workers needed so none waits. */
  peakRunning: number;
}

export function schedule(spreadSeconds: number): Schedule {
  const starts = RANDOM.map((r) => Math.floor(r * spreadSeconds));
  const startsPerSecond = Array.from(
    { length: WINDOW_SECONDS },
    (_, s) => starts.filter((t) => t === s).length,
  );
  let peakRunning = 0;
  for (let s = 0; s < WINDOW_SECONDS; s++) {
    // Jobs that started in this second or the ones before it, within one job's length.
    const running = starts.filter((t) => t <= s && t > s - JOB_SECONDS).length;
    peakRunning = Math.max(peakRunning, running);
  }
  return { startsPerSecond, peakStarts: Math.max(...startsPerSecond), peakRunning };
}
