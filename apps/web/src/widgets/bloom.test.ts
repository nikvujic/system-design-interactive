import { describe, expect, it } from "vitest";
import { buildBloomFilter, falsePositiveShare, lookUp } from "./bloom";

const names = Array.from({ length: 40 }, (_, i) => `member-${i}`);

describe("Bloom filter", () => {
  it("reports every added item as possibly present: never a false negative", () => {
    const filter = buildBloomFilter(names, 256, 3);
    for (const name of names) expect(lookUp(filter, name).present).toBe(true);
  });

  it("reports nothing as present when nothing was added", () => {
    const filter = buildBloomFilter([], 256, 3);
    expect(lookUp(filter, "member-1").present).toBe(false);
    expect(filter.bits.every((bit) => !bit)).toBe(true);
  });

  it("sets at most one bit per hash function for each item", () => {
    const filter = buildBloomFilter(["only"], 256, 3);
    const set = filter.bits.filter(Boolean).length;
    expect(set).toBeGreaterThanOrEqual(1);
    expect(set).toBeLessThanOrEqual(3);
    expect(lookUp(filter, "only").positions).toHaveLength(3);
  });

  it("keeps every position inside the filter", () => {
    const filter = buildBloomFilter([], 80, 8);
    for (let i = 0; i < 500; i++)
      for (const position of lookUp(filter, `name-${i}`).positions) {
        expect(position).toBeGreaterThanOrEqual(0);
        expect(position).toBeLessThan(80);
      }
  });

  it("gives false positives close to the textbook estimate (1 - e^(-kn/m))^k", () => {
    // 256 bits, 3 hash functions, 40 items: (1 - e^(-0.469))^3 ≈ 5.2%.
    const share = falsePositiveShare(buildBloomFilter(names, 256, 3));
    expect(share).toBeGreaterThan(0.025);
    expect(share).toBeLessThan(0.09);
  });

  it("gives fewer false positives with more bits per item", () => {
    const small = falsePositiveShare(buildBloomFilter(names, 160, 3));
    const large = falsePositiveShare(buildBloomFilter(names, 640, 3));
    expect(large).toBeLessThan(small);
  });
});
