import { describe, expect, it } from "vitest";
import { type Approach, type Failure, failureApplies, outcome, playOut } from "./outbox";

const result = (approach: Approach, failure: Failure) => playOut(approach, failure).at(-1)!;

describe("playOut", () => {
  it("saves the order and announces it once when nothing fails, whichever approach", () => {
    for (const approach of ["writeThenPublish", "publishThenWrite", "outbox"] as const) {
      expect(result(approach, "none")).toMatchObject({ orderSaved: true, eventsSent: 1 });
      expect(outcome(playOut(approach, "none"))).toBe("consistent");
    }
  });

  it("leaves an order nobody hears about when the service crashes between writing and publishing", () => {
    expect(result("writeThenPublish", "crash")).toMatchObject({ orderSaved: true, eventsSent: 0 });
    expect(outcome(playOut("writeThenPublish", "crash"))).toBe("orderWithoutEvent");
  });

  it("announces an order that does not exist when the service crashes after publishing first", () => {
    expect(result("publishThenWrite", "crash")).toMatchObject({ orderSaved: false, eventsSent: 1 });
    expect(outcome(playOut("publishThenWrite", "crash"))).toBe("eventWithoutOrder");
  });

  it("cannot take back a saved order when the queue refuses the event afterwards", () => {
    expect(outcome(playOut("writeThenPublish", "queueDown"))).toBe("orderWithoutEvent");
    // Publishing first fails before anything is saved: the customer gets an error and can try again.
    expect(result("publishThenWrite", "queueDown")).toMatchObject({ orderSaved: false, eventsSent: 0 });
    expect(outcome(playOut("publishThenWrite", "queueDown"))).toBe("consistent");
  });

  it("still announces the order with an outbox, after a crash or once the queue is back", () => {
    for (const failure of ["crash", "queueDown"] as const) {
      expect(result("outbox", failure)).toMatchObject({ orderSaved: true, eventsSent: 1 });
      expect(outcome(playOut("outbox", failure))).toBe("consistent");
    }
  });

  it("sends the event twice when the relay crashes after publishing but before marking it sent", () => {
    expect(result("outbox", "relayCrash")).toMatchObject({ orderSaved: true, eventsSent: 2 });
    expect(outcome(playOut("outbox", "relayCrash"))).toBe("duplicateEvent");
  });

  it("offers the relay crash only with an outbox, the only approach with a relay", () => {
    expect(failureApplies("outbox", "relayCrash")).toBe(true);
    expect(failureApplies("writeThenPublish", "relayCrash")).toBe(false);
    expect(failureApplies("publishThenWrite", "crash")).toBe(true);
  });
});
