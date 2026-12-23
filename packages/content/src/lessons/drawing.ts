import { type Annotation, type Design, parseDraftDesign, type SketchComponent } from "@sdi/schema";

/** The words a drawing uses for the kinds of boxes, and the planned component each is drawn as. */
const BOXES: Record<string, SketchComponent> = {
  user: "user",
  app: "mobileApp",
  service: "service",
  data: "dataStore",
  files: "objectStorage",
  warehouse: "dataWarehouse",
  cdn: "cdn",
  gateway: "apiGateway",
  search: "searchIndex",
  external: "externalService",
  logs: "logging",
};

/** The distance between two columns and between two rows, on which boxes and notes are placed. */
const COLUMN = 340;
const ROW = 120;
/** About how large a box is drawn, to put an area around a few of them. */
export const BOX_SIZE = { width: 192, height: 56 };
const AREA_PADDING = 28;
const AREA_LABEL = 24;

/**
 * A picture for the canvas that explains a step and is not simulated, from one line for each thing in it:
 *
 * - `service api 1,0 App server`: a box with its kind, id, column and row, and name.
 * - `note 1,1.5 Text`: a note at a column and row.
 * - `api > db : reads`: an arrow between two boxes, optionally with a label.
 * - `area Europe : api db`: a boundary around the boxes named.
 *
 * Arrows leave a box on its right and arrive on the left, so what comes later goes further right. With `base`, the
 * picture is added to a design that runs.
 */
export function drawing(text: string, base?: { nodes: object[]; edges: object[] }): Design {
  const annotations: Annotation[] = [];
  const links: { from: string; to: string; label?: string }[] = [];
  const boxes = new Map<string, { x: number; y: number }>();
  const place = (at: string) => {
    const [column, row] = at.split(",").map(Number);
    return { x: Math.round(column! * COLUMN), y: Math.round(row! * ROW) };
  };
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  for (const line of lines) {
    const id = `drawn-${annotations.length + 1}`;
    const arrow = /^(\S+) > (\S+)(?: : (.+))?$/.exec(line);
    const note = /^note (\S+) (.+)$/.exec(line);
    const area = /^area (.+) : (.+)$/.exec(line);
    const box = /^(\S+) (\S+) ([-\d.]+,[-\d.]+) (.+)$/.exec(line);
    if (arrow) {
      links.push({ from: arrow[1]!, to: arrow[2]!, ...(arrow[3] !== undefined && { label: arrow[3] }) });
    } else if (note) {
      annotations.push({ id, kind: "note", text: note[2]!, position: place(note[1]!) });
    } else if (area) {
      const inside = area[2]!.split(" ").map((name) => {
        const position = boxes.get(name);
        if (!position) throw new Error(`No box "${name}" before the area "${area[1]}"`);
        return position;
      });
      const left = Math.min(...inside.map((p) => p.x)) - AREA_PADDING;
      const top = Math.min(...inside.map((p) => p.y)) - AREA_PADDING - AREA_LABEL;
      const right = Math.max(...inside.map((p) => p.x)) + BOX_SIZE.width + AREA_PADDING;
      const bottom = Math.max(...inside.map((p) => p.y)) + BOX_SIZE.height + AREA_PADDING;
      const size = { width: right - left, height: bottom - top };
      annotations.push({ id, kind: "boundary", label: area[1]!, position: { x: left, y: top }, size });
    } else if (box && BOXES[box[1]!]) {
      const position = place(box[3]!);
      boxes.set(box[2]!, position);
      annotations.push({
        id: box[2]!,
        kind: "sketch",
        component: BOXES[box[1]!]!,
        label: box[4]!,
        position,
      });
    } else {
      throw new Error(`Not a line of a drawing: "${line}"`);
    }
  }
  const result = parseDraftDesign({ schemaVersion: 2, nodes: [], edges: [], ...base, annotations, links });
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.design;
}
