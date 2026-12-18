/**
 * Answering language-model requests on one GPU that can write several answers at once. Every second it
 * adds the same amount of text to each answer in the batch, so an answer takes as long as its text is
 * long. With fixed batches, a new batch starts only when the last answer of the old one is done; with
 * continuous batching, a waiting request takes a place the moment one is free.
 */

/** Seconds of writing each waiting request needs, in order of arrival; all arrived at second 0. */
export const ANSWERS = [2, 9, 3, 2, 8, 2, 3, 2, 7, 2, 3, 2] as const;

export interface Answer {
  /** Which request, from 1. */
  request: number;
  /** The place in the batch it is written in, from 0. */
  place: number;
  from: number;
  to: number;
}

export interface BatchRun {
  answers: Answer[];
  /** When the last answer is done. */
  seconds: number;
  /** Share of the GPU's places that were writing until then. */
  used: number;
  /** Average time from asking to the complete answer. */
  averageSeconds: number;
}

export function runBatches(places: number, continuous: boolean): BatchRun {
  const freeAt = Array.from({ length: places }, () => 0);
  const answers = ANSWERS.map((length, i): Answer => {
    // A fixed batch is full or just finished when the next one starts: everyone waits for its slowest.
    if (!continuous && i % places === 0) freeAt.fill(Math.max(...freeAt));
    const from = continuous ? Math.min(...freeAt) : freeAt[i % places]!;
    const place = continuous ? freeAt.indexOf(from) : i % places;
    freeAt[place] = from + length;
    return { request: i + 1, place, from, to: from + length };
  });
  const seconds = Math.max(...freeAt);
  const written = ANSWERS.reduce((sum, length) => sum + length, 0);
  return {
    answers,
    seconds,
    used: written / (places * seconds),
    averageSeconds: answers.reduce((sum, answer) => sum + answer.to, 0) / answers.length,
  };
}
