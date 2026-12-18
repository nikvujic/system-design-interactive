/**
 * A metric such as "request latency" is stored as one time series per combination of label values:
 * every endpoint, status code, region and host gets its own series. The number of series is the
 * product of the labels' value counts, and storage grows with it. A label with many values, such as a
 * user id, multiplies everything.
 */
export interface Label {
  id: string;
  name: string;
  values: number;
}

export const LABELS: Label[] = [
  { id: "endpoint", name: "endpoint", values: 50 },
  { id: "status", name: "status code", values: 5 },
  { id: "region", name: "region", values: 4 },
  { id: "host", name: "host", values: 200 },
  { id: "user", name: "user id", values: 1_000_000 },
];

/** One sample every 10 seconds. */
export const SAMPLES_PER_DAY = 8_640;
/** Bytes per sample after the usual time-series compression; an initial estimate. */
export const BYTES_PER_SAMPLE = 1.5;
/** Above this many series, a single metrics store struggles to keep its index in memory; an initial estimate. */
export const TOO_MANY_SERIES = 10_000_000;

export interface Cardinality {
  series: number;
  bytesPerDay: number;
  tooMany: boolean;
}

/** The series and daily storage for one metric with these labels. */
export function cardinality(labels: readonly string[]): Cardinality {
  const series = LABELS.filter((label) => labels.includes(label.id)).reduce(
    (product, label) => product * label.values,
    1,
  );
  return {
    series,
    bytesPerDay: series * SAMPLES_PER_DAY * BYTES_PER_SAMPLE,
    tooMany: series > TOO_MANY_SERIES,
  };
}

/** A byte count in the largest fitting unit, such as "1.3 GB". */
export function bytes(value: number): string {
  const units = ["bytes", "KB", "MB", "GB", "TB", "PB"];
  let unit = 0;
  let scaled = value;
  while (scaled >= 1000 && unit < units.length - 1) {
    scaled /= 1000;
    unit++;
  }
  return `${scaled >= 100 || unit === 0 ? Math.round(scaled) : scaled.toFixed(1)} ${units[unit]}`;
}
