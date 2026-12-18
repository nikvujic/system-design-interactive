import { describe, expect, it } from "vitest";
import { budgetUsed, chainAvailability, DAYS_PER_PERIOD, downtimeMinutes } from "./availability";

describe("chainAvailability", () => {
  it("multiplies the availability of parts that all have to work", () => {
    // Three parts at 99.9% each: 0.999^3 = 0.997003.
    expect(
      chainAvailability([
        { availability: 0.999, copies: 1 },
        { availability: 0.999, copies: 1 },
        { availability: 0.999, copies: 1 },
      ]),
    ).toBeCloseTo(0.997003, 6);
  });

  it("needs every copy down for a part with spare copies to fail", () => {
    // Two copies at 99% each fail together 1% of 1% of the time: 99.99% up.
    expect(chainAvailability([{ availability: 0.99, copies: 2 }])).toBeCloseTo(0.9999, 6);
  });
});

describe("downtimeMinutes", () => {
  it("allows about 43 minutes a month at 99.9%, and about 4 at 99.99%", () => {
    expect(DAYS_PER_PERIOD).toBe(30);
    expect(downtimeMinutes(0.999)).toBeCloseTo(43.2, 6);
    expect(downtimeMinutes(0.9999)).toBeCloseTo(4.32, 6);
  });
});

describe("budgetUsed", () => {
  it("counts an incident's minutes in proportion to the share of requests that failed", () => {
    // 15 minutes of total failure plus 3 hours at 10% failing: 15 + 18 = 33 minutes' worth.
    expect(
      budgetUsed([
        { minutes: 15, failingShare: 1 },
        { minutes: 180, failingShare: 0.1 },
      ]),
    ).toBeCloseTo(33, 6);
  });
});
