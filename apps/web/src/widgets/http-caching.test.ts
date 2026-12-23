import { describe, expect, it } from "vitest";
import { clearEdge, type Journey, newJourney, open, publish, type Rule, wait } from "./http-caching";

const last = (journey: Journey) => journey.visits.at(-1)!;
/** Plays steps in order and returns the last visit. */
const play = (rule: Rule, ...steps: ((journey: Journey) => Journey)[]) =>
  last(steps.reduce((journey, step) => step(journey), newJourney(rule)));
const minutes = (count: number) => (journey: Journey) => wait(journey, count);

describe("a file kept by a browser and a CDN", () => {
  it("comes from the origin the first time, whatever the rule", () => {
    for (const rule of ["keep", "ask", "edgeOnly", "newName"] as const)
      expect(play(rule, open)).toMatchObject({ from: "origin", version: 1, sent: true, old: false });
  });

  it("is shown old for the time it may be kept, without a request", () => {
    expect(play("keep", open, publish, open)).toMatchObject({ from: "browser", version: 1, old: true });
    expect(play("keep", open, publish, minutes(9), open)).toMatchObject({ from: "browser", old: true });
    expect(play("keep", open, publish, minutes(10), open)).toMatchObject({ from: "origin", version: 2 });
  });

  it("counts the age from when the origin sent it, not from when the browser got it", () => {
    // The CDN took it at minute 0. A browser that gets it from there at minute 6 may keep it until minute 10.
    const second = [open, minutes(6), (journey: Journey) => ({ ...journey, browser: undefined }), open];
    expect(play("keep", ...second)).toMatchObject({ from: "edge", sent: true });
    expect(play("keep", ...second, minutes(3), open)).toMatchObject({ from: "browser" });
    expect(play("keep", ...second, minutes(4), open)).toMatchObject({ from: "origin" });
  });

  it("is never old when every visit asks, and is only sent when it changed", () => {
    expect(play("ask", open, open)).toMatchObject({ from: "origin", version: 1, sent: false });
    expect(play("ask", open, publish, open)).toMatchObject({ from: "origin", version: 2, sent: true });
  });

  it("can be cleared at the CDN, but not in a browser that keeps it", () => {
    expect(play("edgeOnly", open, publish, open)).toMatchObject({ from: "edge", sent: false, old: true });
    expect(play("edgeOnly", open, publish, clearEdge, open)).toMatchObject({ from: "origin", version: 2 });
    expect(play("keep", open, publish, clearEdge, open)).toMatchObject({ from: "browser", old: true });
  });

  it("is both kept for long and never old when each version has a name of its own", () => {
    expect(play("newName", open, minutes(500), open)).toMatchObject({ from: "browser", old: false });
    expect(play("newName", open, publish, open)).toMatchObject({ from: "origin", version: 2, sent: true });
  });
});
