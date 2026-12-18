import { describe, expect, it } from "vitest";
import { seconds } from "./time";
import { TokenBucket } from "./token-bucket";

describe("TokenBucket", () => {
  it("lets a full bucket's worth through at once, then the rate", () => {
    const bucket = new TokenBucket(10, 5, 0);
    const burst = Array.from({ length: 8 }, () => bucket.take(0)).filter(Boolean).length;
    expect(burst).toBe(5);
    // A second later, ten more tokens have come in, but the bucket holds only five.
    const later = Array.from({ length: 8 }, () => bucket.take(seconds(1))).filter(Boolean).length;
    expect(later).toBe(5);
  });

  it("starts full again when a limit that was switched off is switched back on", () => {
    const bucket = new TokenBucket(10, 5, 0);
    for (let i = 0; i < 5; i++) bucket.take(0);
    bucket.retune(0, 5, 0);
    bucket.retune(10, 5, seconds(60));
    expect(bucket.take(seconds(60))).toBe(true);
  });
});
