/** How the origin lets copies of a file be kept. */
export type Rule =
  /** Browser and CDN keep it for ten minutes. */
  | "keep"
  /** Both keep it, but ask the origin before every use whether it has changed. */
  | "ask"
  /** The CDN keeps it for ten minutes; browsers ask the CDN before every use. */
  | "edgeOnly"
  /** Kept for a year, and every version gets a name of its own. */
  | "newName";

interface Copy {
  version: number;
  /** When the origin sent it, in minutes. A copy passed on by the CDN keeps its age. */
  since: number;
}

export interface Visit {
  minute: number;
  /** Who gave the final word on what to show. */
  from: "browser" | "edge" | "origin";
  /** The version shown, and whether a newer one was published. */
  version: number;
  old: boolean;
  /** Whether the file itself travelled to the browser, rather than nothing or "not changed". */
  sent: boolean;
}

export interface Journey {
  rule: Rule;
  minute: number;
  published: number;
  browser?: Copy | undefined;
  edge?: Copy | undefined;
  visits: Visit[];
}

const YEAR = 365 * 24 * 60;
/** For how many minutes each may use its copy without asking. */
const KEEPS: Record<Rule, { browser: number; edge: number }> = {
  keep: { browser: 10, edge: 10 },
  ask: { browser: 0, edge: 0 },
  edgeOnly: { browser: 0, edge: 10 },
  newName: { browser: YEAR, edge: YEAR },
};

export const newJourney = (rule: Rule): Journey => ({ rule, minute: 0, published: 1, visits: [] });
export const wait = (journey: Journey, minutes: number): Journey => ({
  ...journey,
  minute: journey.minute + minutes,
});
export const publish = (journey: Journey): Journey => ({ ...journey, published: journey.published + 1 });
export const clearEdge = (journey: Journey): Journey => ({ ...journey, edge: undefined });

/** A visitor opens the page: the nearest copy that may be used answers, or the origin does. */
export function open(journey: Journey): Journey {
  const { rule, minute, published, visits } = journey;
  const usable = (copy: Copy | undefined, keeps: number) => {
    if (!copy || minute - copy.since >= keeps) return undefined;
    // With a name per version, the page asks for the new name, of which nobody has a copy yet.
    return rule === "newName" && copy.version !== published ? undefined : copy;
  };
  const seen = (from: Visit["from"], copy: Copy) => ({
    minute,
    from,
    version: copy.version,
    old: copy.version < published,
    sent: from !== "browser" && copy.version !== journey.browser?.version,
  });
  const own = usable(journey.browser, KEEPS[rule].browser);
  if (own) return { ...journey, visits: [...visits, seen("browser", own)] };
  const near = usable(journey.edge, KEEPS[rule].edge);
  const copy = near ?? { version: published, since: minute };
  return {
    ...journey,
    browser: copy,
    edge: copy,
    visits: [...visits, seen(near ? "edge" : "origin", copy)],
  };
}
