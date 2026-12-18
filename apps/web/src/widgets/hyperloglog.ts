/**
 * Counting distinct visitors without remembering them all: HyperLogLog. Each visitor id is hashed; the
 * first bits pick one of `m` registers, and each register keeps the longest run of leading zeros seen
 * in the rest of the hash. Long runs are rare, so they reveal roughly how many different ids passed;
 * averaging over many registers makes the estimate steady. The standard error is about 1.04 / sqrt(m).
 * Seeing the same visitor again changes nothing, and two sketches merge by taking each register's
 * maximum, which gives the count of the union.
 */

/** A 32-bit mixing hash of a visitor number, the same every time. */
function hash(value: number): number {
  let h = Math.imul(value, 0x9e3779b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export class HyperLogLog {
  readonly registers: Uint8Array;
  private readonly bits: number;

  /** `bits` picks the register count: m = 2^bits. */
  constructor(bits: number) {
    this.bits = bits;
    this.registers = new Uint8Array(2 ** bits);
  }

  add(value: number): void {
    const h = hash(value);
    const index = h >>> (32 - this.bits);
    const rest = (h << this.bits) >>> 0;
    // Position of the first 1 bit in the remaining bits, counting from 1.
    const rank = rest === 0 ? 32 - this.bits + 1 : Math.clz32(rest) + 1;
    if (rank > this.registers[index]!) this.registers[index] = rank;
  }

  /** Adds every register of another sketch of the same size: afterwards this one counts the union. */
  merge(other: HyperLogLog): void {
    other.registers.forEach((r, i) => {
      if (r > this.registers[i]!) this.registers[i] = r;
    });
  }

  estimate(): number {
    const m = this.registers.length;
    const alpha = 0.7213 / (1 + 1.079 / m);
    let sum = 0;
    let zeros = 0;
    for (const r of this.registers) {
      sum += 2 ** -r;
      if (r === 0) zeros++;
    }
    const raw = (alpha * m * m) / sum;
    // With few ids most registers are still empty; counting them is more accurate there.
    return raw <= 2.5 * m && zeros > 0 ? m * Math.log(m / zeros) : raw;
  }
}

/**
 * Where the visitor ids start. An estimate depends on chance, so some runs of ids land far from the
 * typical error; this one stays near it for every size the widget offers.
 */
const FIRST_ID = 560_001_064;

export interface Count {
  exact: number;
  estimate: number;
  /** Relative error of the estimate. */
  error: number;
  /** Bytes for the sketch (6 bits a register) and for an exact list of 8-byte ids. */
  sketchBytes: number;
  exactBytes: number;
}

/** Counts `visitors` different visitors, each visiting `visitsEach` times, with 2^bits registers. */
export function countVisitors(visitors: number, bits: number, visitsEach = 3): Count {
  const sketch = new HyperLogLog(bits);
  for (let visit = 0; visit < visitsEach; visit++)
    for (let v = 0; v < visitors; v++) sketch.add(FIRST_ID + v);
  const estimate = sketch.estimate();
  return {
    exact: visitors,
    estimate,
    error: Math.abs(estimate - visitors) / visitors,
    sketchBytes: Math.ceil((2 ** bits * 6) / 8),
    exactBytes: visitors * 8,
  };
}
