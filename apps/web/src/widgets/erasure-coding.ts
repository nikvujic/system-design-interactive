/** How an object is kept on several machines: cut into `data` pieces, with `spare` pieces computed from them. */
export interface Scheme {
  label: string;
  data: number;
  spare: number;
}

/** Whole copies are the case of one data piece, whose spares are the same as itself. */
export const SCHEMES = {
  copies: { label: "3 whole copies", data: 1, spare: 2 },
  fourAndTwo: { label: "4 pieces + 2 computed", data: 4, spare: 2 },
  eightAndFour: { label: "8 pieces + 4 computed", data: 8, spare: 4 },
} satisfies Record<string, Scheme>;
export type SchemeId = keyof typeof SCHEMES;

export const MACHINES = 12;
export const OBJECT_MB = 24;

export interface StoredObject {
  /** What each machine holds, by its place; undefined for a machine that holds nothing of the object. */
  held: (string | undefined)[];
  pieceMb: number;
  storedMb: number;
  /** Pieces on machines that run. */
  left: number;
  /** Any this many pieces give the object back. */
  needed: number;
  readable: boolean;
}

/** One object kept by a scheme, a piece per machine, while the machines in `stopped` are away. */
export function storeObject(id: SchemeId, stopped: ReadonlySet<number>): StoredObject {
  const { data, spare } = SCHEMES[id];
  const pieces = data + spare;
  const pieceMb = OBJECT_MB / data;
  const held = Array.from({ length: MACHINES }, (_, i) => {
    if (i >= pieces) return undefined;
    if (data === 1) return `Copy ${i + 1}`;
    return i < data ? `Piece ${i + 1}` : `Computed ${i - data + 1}`;
  });
  const left = held.filter((piece, i) => piece !== undefined && !stopped.has(i)).length;
  return { held, pieceMb, storedMb: pieces * pieceMb, left, needed: data, readable: left >= data };
}
