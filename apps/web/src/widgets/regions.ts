/**
 * A service in two regions, and what happens when the region serving it fails: how many recent
 * writes are lost (the recovery point) and how long users cannot use it (the recovery time). The
 * figures are initial estimates for illustration.
 */
export type Setup = "backups" | "asyncStandby" | "syncStandby" | "activeActive";

export interface RegionSettings {
  setup: Setup;
  /** How far the other region's copy trails, with asynchronous replication, in milliseconds. */
  lagMs: number;
  /** How long resolvers may keep the old DNS answer after the switch, in seconds. */
  dnsTtlSeconds: number;
}

export const WRITES_PER_SECOND = 200;
/** A round trip between the two regions, which a synchronous write waits for. */
export const CROSS_REGION_RTT_MS = 70;
/** Health checks notice the failure after this long. */
export const DETECT_SECONDS = 60;
/** Promoting the standby database to take writes. */
export const PROMOTE_SECONDS = 60;
/** Restoring last night's backup into a new database in the other region. */
export const RESTORE_SECONDS = 4 * 3600;
/** The newest backup is, on average, half a day old when the region fails. */
export const BACKUP_AGE_SECONDS = 12 * 3600;

export interface FailoverResult {
  /** Writes confirmed to users that the surviving region never received. */
  writesLost: number;
  /** Seconds until every user is served again. */
  downtimeSeconds: number;
  /** Time added to every write on a normal day, in milliseconds. */
  extraWriteMs: number;
}

/** What one region failing costs under these settings. */
export function failover({ setup, lagMs, dnsTtlSeconds }: RegionSettings): FailoverResult {
  switch (setup) {
    case "backups":
      return {
        writesLost: WRITES_PER_SECOND * BACKUP_AGE_SECONDS,
        downtimeSeconds: DETECT_SECONDS + RESTORE_SECONDS + dnsTtlSeconds,
        extraWriteMs: 0,
      };
    case "asyncStandby":
      return {
        writesLost: Math.round((WRITES_PER_SECOND * lagMs) / 1000),
        downtimeSeconds: DETECT_SECONDS + PROMOTE_SECONDS + dnsTtlSeconds,
        extraWriteMs: 0,
      };
    case "syncStandby":
      return {
        writesLost: 0,
        downtimeSeconds: DETECT_SECONDS + PROMOTE_SECONDS + dnsTtlSeconds,
        extraWriteMs: CROSS_REGION_RTT_MS,
      };
    case "activeActive":
      // Both regions already take traffic, so nothing needs promoting: users move once their
      // resolvers drop the failed region's address. Half the writes were made in the failed region.
      return {
        writesLost: Math.round((WRITES_PER_SECOND * lagMs) / 1000 / 2),
        downtimeSeconds: DETECT_SECONDS + dnsTtlSeconds,
        extraWriteMs: 0,
      };
  }
}
