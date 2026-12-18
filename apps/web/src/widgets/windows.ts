/**
 * Counting clicks per minute from a stream where clicks arrive late and out of order. Each click has
 * the time it happened (event time) and the time it reached the counter (arrival time). Windows are
 * one minute of event time. A window's count is published once the counter is sure enough that no
 * more of its clicks will come: when it has seen a click that happened `waitSeconds` after the
 * window ended (the watermark). Clicks for a window already published are late and dropped.
 *
 * Counting by arrival time instead puts each click in the minute it arrived, which needs no waiting
 * but counts delayed clicks in the wrong minute.
 */
export type Counting = "eventTime" | "arrivalTime";

export interface Click {
  id: string;
  /** Seconds since 12:00 when the user clicked. */
  happened: number;
  /** Seconds since 12:00 when the click reached the counter. */
  arrived: number;
}

/** Twelve clicks from a phone app: most arrive within seconds, a few after the phone reconnects. */
export const CLICKS: Click[] = [
  { id: "a", happened: 5, arrived: 6 },
  { id: "b", happened: 20, arrived: 22 },
  { id: "c", happened: 41, arrived: 43 },
  { id: "d", happened: 55, arrived: 75 },
  { id: "e", happened: 58, arrived: 61 },
  { id: "f", happened: 66, arrived: 68 },
  { id: "g", happened: 80, arrived: 81 },
  { id: "h", happened: 50, arrived: 100 },
  { id: "i", happened: 104, arrived: 106 },
  { id: "j", happened: 115, arrived: 140 },
  { id: "k", happened: 130, arrived: 132 },
  { id: "l", happened: 150, arrived: 185 },
];

export const WINDOW_SECONDS = 60;

export interface WindowResult {
  /** The window's start, in seconds since 12:00. */
  start: number;
  /** Clicks counted in it. */
  counted: string[];
  /** When its count was published, in seconds since 12:00, or `undefined` if it never was (the stream ended). */
  publishedAt: number | undefined;
}

export interface Counts {
  windows: WindowResult[];
  /** Clicks that arrived after their window was published, and were dropped. */
  dropped: string[];
  /** Clicks counted in a minute other than the one they happened in. */
  misplaced: string[];
}

/** Counts the clicks in one-minute windows, processing them in arrival order. */
export function countClicks(counting: Counting, waitSeconds: number): Counts {
  const byArrival = [...CLICKS].sort((x, y) => x.arrived - y.arrived);
  const windowOf = (click: Click) =>
    Math.floor((counting === "eventTime" ? click.happened : click.arrived) / WINDOW_SECONDS) * WINDOW_SECONDS;
  const windows = new Map<number, WindowResult>();
  const dropped: string[] = [];
  const misplaced: string[] = [];
  let watermark = Number.NEGATIVE_INFINITY;
  const publishUpTo = (time: number, now: number) => {
    for (const window of windows.values())
      if (window.publishedAt === undefined && window.start + WINDOW_SECONDS <= time) window.publishedAt = now;
  };
  for (const click of byArrival) {
    const start = windowOf(click);
    if (counting === "arrivalTime") {
      // Each minute is published as soon as the clock passes its end; nothing is ever late.
      publishUpTo(click.arrived, click.arrived);
    }
    const window = windows.get(start) ?? { start, counted: [], publishedAt: undefined };
    windows.set(start, window);
    if (window.publishedAt !== undefined) {
      dropped.push(click.id);
    } else {
      window.counted.push(click.id);
      if (start !== Math.floor(click.happened / WINDOW_SECONDS) * WINDOW_SECONDS) misplaced.push(click.id);
    }
    if (counting === "eventTime") {
      watermark = Math.max(watermark, click.happened - waitSeconds);
      publishUpTo(watermark, click.arrived);
    }
  }
  return { windows: [...windows.values()].sort((x, y) => x.start - y.start), dropped, misplaced };
}
