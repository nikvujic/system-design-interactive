import { describe, expect, it } from "vitest";
import { type Bill, monthlyBill } from "./monthly-bill";

const line = (bill: Bill, start: string) => bill.lines.find((l) => l.label.startsWith(start))?.monthly;

describe("a shop's monthly bill", () => {
  it("adds up machines and data", () => {
    const bill = monthlyBill(1000, 20, false);
    // 1,000 × 2.4 ms keep 2.4 cores busy, or 4 cores at 60%: one server would do, and a second is the spare.
    expect(line(bill, "Servers (2)")).toBe(240);
    // 100 queries a second × 2 ms fit in the smallest database of 2 cores, with a replica.
    expect(line(bill, "Database")).toBe(240);
    // 52,560 GB at $0.008, on top of $20.
    expect(line(bill, "Load balancer")).toBeCloseTo(440.48, 2);
    expect(line(bill, "Data to users")).toBeCloseTo(4479.2, 2);
    expect(bill.total).toBeCloseTo(5399.68, 2);
    // 2,628 million requests a month.
    expect(bill.perMillionRequests).toBeCloseTo(2.05, 2);
  });

  it("costs much less per request as traffic grows, until the machines are full", () => {
    const perMillion = [10, 100, 1000].map((rate) => monthlyBill(rate, 2, false).perMillionRequests);
    expect(perMillion[1]).toBeLessThan(perMillion[0]! / 5);
    expect(perMillion[2]).toBeLessThan(perMillion[1]! / 3);
  });

  it("needs a tenth of the machines behind a CDN that answers nine in ten", () => {
    // 100,000 a second need 400 cores, which are 100 servers; 10,000 need 40, which are 10.
    expect(line(monthlyBill(100_000, 20, false), "Servers (100)")).toBe(12_000);
    expect(line(monthlyBill(100_000, 20, true), "Servers (10)")).toBe(1200);
  });
});
