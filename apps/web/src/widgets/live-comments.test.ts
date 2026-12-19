import { describe, expect, it } from "vitest";
import { deliver } from "./live-comments";

describe("delivering live comments", () => {
  it("multiplies comments by viewers when each is pushed on its own", () => {
    // A million viewers x 500 comments a second, 200 bytes each.
    expect(deliver(1_000_000, 500, false, false)).toEqual({
      sendsPerSecond: 500_000_000,
      gigabitsPerSecond: 800,
      servers: 500,
      limitedBy: "sends",
    });
  });

  it("needs far fewer sends with batching, but as much data", () => {
    expect(deliver(1_000_000, 500, true, false)).toEqual({
      sendsPerSecond: 1_000_000,
      gigabitsPerSecond: 800,
      servers: 10,
      limitedBy: "connections",
    });
  });

  it("needs less data when each viewer gets only what they can read", () => {
    expect(deliver(1_000_000, 500, true, true).gigabitsPerSecond).toBe(16);
  });

  it("changes nothing for a quiet stream", () => {
    expect(deliver(1_000, 1, false, false)).toEqual(deliver(1_000, 1, true, true));
  });
});
