import { describe, expect, it } from "vitest";
import { tokenBucket } from "./token-bucket";

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe("tokenBucket", () => {
  it("lets a burst through up to the bucket's size at once", () => {
    // A full bucket of 20 takes 20 of a 30-request burst and rejects the other 10.
    const outcome = tokenBucket([30], 20, 10);
    expect(outcome.allowed).toEqual([20]);
    expect(outcome.rejected).toEqual([10]);
  });

  it("allows only the refill rate once a sustained flood has emptied the bucket", () => {
    // 100 requests every 200 ms against 10 tokens a second: after the first 20, 2 per bucket get through.
    const flood = Array.from({ length: 20 }, () => 100);
    const outcome = tokenBucket(flood, 20, 10);
    expect(outcome.allowed.slice(5)).toEqual(Array.from({ length: 15 }, () => 2));
  });

  it("never holds more tokens than its size", () => {
    const quiet = Array.from({ length: 50 }, () => 0);
    expect(Math.max(...tokenBucket(quiet, 15, 30).tokens)).toBe(15);
  });

  it("allows or rejects every request", () => {
    const traffic = [5, 40, 0, 12, 3];
    const outcome = tokenBucket(traffic, 10, 20);
    expect(sum(outcome.allowed) + sum(outcome.rejected)).toBe(sum(traffic));
  });
});
