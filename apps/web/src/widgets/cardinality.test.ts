import { describe, expect, it } from "vitest";
import { bytes, cardinality } from "./cardinality";

describe("metric cardinality", () => {
  it("multiplies the labels' value counts", () => {
    expect(cardinality([]).series).toBe(1);
    expect(cardinality(["endpoint", "status", "region"]).series).toBe(1_000);
    expect(cardinality(["endpoint", "status", "region", "host"]).series).toBe(200_000);
  });

  it("explodes with a user id label", () => {
    const result = cardinality(["endpoint", "status", "user"]);
    expect(result.series).toBe(250_000_000);
    expect(result.tooMany).toBe(true);
  });

  it("stores samples every 10 seconds at about 1.5 bytes each", () => {
    // 1,000 series × 8,640 samples a day × 1.5 bytes.
    expect(cardinality(["endpoint", "status", "region"]).bytesPerDay).toBe(12_960_000);
    expect(bytes(12_960_000)).toBe("13.0 MB");
  });
});
