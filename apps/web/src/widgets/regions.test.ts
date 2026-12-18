import { describe, expect, it } from "vitest";
import { failover } from "./regions";

describe("failover", () => {
  it("loses the writes still in flight to the standby with asynchronous replication", () => {
    // 200 writes a second, 2 seconds behind: 400 writes confirmed to users but never copied.
    const result = failover({ setup: "asyncStandby", lagMs: 2000, dnsTtlSeconds: 30 });
    expect(result.writesLost).toBe(400);
    // Detect (60 s) + promote (60 s) + DNS answers expiring (30 s).
    expect(result.downtimeSeconds).toBe(150);
    expect(result.extraWriteMs).toBe(0);
  });

  it("loses nothing with synchronous replication, but every write waits for the other region", () => {
    const result = failover({ setup: "syncStandby", lagMs: 2000, dnsTtlSeconds: 30 });
    expect(result.writesLost).toBe(0);
    expect(result.extraWriteMs).toBe(70);
  });

  it("moves users faster with both regions active, since nothing needs promoting", () => {
    const active = failover({ setup: "activeActive", lagMs: 2000, dnsTtlSeconds: 30 });
    const standby = failover({ setup: "asyncStandby", lagMs: 2000, dnsTtlSeconds: 30 });
    expect(active.downtimeSeconds).toBeLessThan(standby.downtimeSeconds);
  });

  it("keeps users on the failed region for as long as the DNS answer may be cached", () => {
    const short = failover({ setup: "asyncStandby", lagMs: 100, dnsTtlSeconds: 30 });
    const long = failover({ setup: "asyncStandby", lagMs: 100, dnsTtlSeconds: 300 });
    expect(long.downtimeSeconds - short.downtimeSeconds).toBe(270);
  });

  it("loses hours of writes and takes hours to restore with backups alone", () => {
    const result = failover({ setup: "backups", lagMs: 100, dnsTtlSeconds: 30 });
    expect(result.writesLost).toBe(200 * 12 * 3600);
    expect(result.downtimeSeconds).toBeGreaterThan(4 * 3600);
  });
});
