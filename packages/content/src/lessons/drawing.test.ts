import type { Annotation, Design } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { BOX_SIZE, drawing } from "./drawing";
import { LESSONS } from "./index";

describe("drawing", () => {
  it("draws boxes, arrows and notes, with later columns further right and later rows further down", () => {
    const { nodes, annotations, links } = drawing(`
      user ana 0,0 Ana's browser
      service api 1,1 App server
      ana > api : opens a page
      note 0,2 Who is asking?
    `);
    expect(nodes).toEqual([]);
    const [ana, api, note] = annotations;
    expect(ana).toMatchObject({ id: "ana", kind: "sketch", component: "user", label: "Ana's browser" });
    expect(api!.position.x).toBeGreaterThan(ana!.position.x);
    expect(api!.position.y).toBeGreaterThan(ana!.position.y);
    expect(note).toMatchObject({ kind: "note", text: "Who is asking?" });
    expect(links).toEqual([{ from: "ana", to: "api", label: "opens a page" }]);
  });

  it("puts an area around the boxes it names", () => {
    const [a, b, area] = drawing(`
      data a 0,0 Copy 1
      data b 0,1 Copy 2
      area Europe : a b
    `).annotations;
    if (area?.kind !== "boundary") throw new Error("not an area");
    expect(area.label).toBe("Europe");
    expect(area.position.x).toBeLessThan(a!.position.x);
    expect(area.position.y).toBeLessThan(a!.position.y);
    expect(area.position.y + area.size.height).toBeGreaterThan(b!.position.y + BOX_SIZE.height);
  });

  it("refuses a line it does not know, and an area around a box that is not there", () => {
    expect(() => drawing("robot r 0,0 A robot")).toThrow("robot");
    expect(() => drawing("area Europe : a")).toThrow("a");
  });
});

/** About how much room a box or note takes on the canvas. */
function roomOf(annotation: Annotation) {
  const { x, y } = annotation.position;
  if (annotation.kind !== "note") return { x, y, ...BOX_SIZE };
  // A note is 220 wide with about 32 characters on a line of 17.
  const lines = Math.max(3, Math.ceil(annotation.text.length / 32));
  return { x, y, width: 220, height: 18 + lines * 17 };
}

/** What makes a drawing hard to read: cards on top of each other, and names or labels that do not fit. */
function troubleWith(design: Design): string[] {
  const cards = design.annotations.filter((a) => a.kind !== "boundary");
  const trouble: string[] = [];
  cards.forEach((card, i) => {
    const a = roomOf(card);
    for (const other of cards.slice(i + 1)) {
      const b = roomOf(other);
      if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height)
        trouble.push(`${card.id} and ${other.id} overlap`);
    }
    if (card.kind === "sketch" && card.label.length > 23) trouble.push(`"${card.label}" is too long`);
  });
  for (const area of design.annotations) {
    // Its name is in capitals, about 8 wide.
    if (area.kind === "boundary" && area.label.length * 8 + 20 > area.size.width)
      trouble.push(`"${area.label}" does not fit its area`);
  }
  if (design.nodes.length === 0 && cards.length > 0) {
    // A wider picture is made smaller to fit the canvas, until its text is too small.
    const rooms = cards.map(roomOf);
    const width = Math.max(...rooms.map((r) => r.x + r.width)) - Math.min(...rooms.map((r) => r.x));
    if (width > 1050) trouble.push(`${width} wide`);
  }
  for (const link of design.links) {
    const [from, to] = [link.from, link.to].map((id) => cards.find((card) => card.id === id));
    if (!from || !to) continue;
    const gap = to.position.x - from.position.x - BOX_SIZE.width;
    if (gap <= 0) trouble.push(`${link.from} > ${link.to} does not go to the right`);
    // Labels are 10 pixels high in a font whose characters are 6 wide.
    else if ((link.label?.length ?? 0) * 6 + 10 > gap) trouble.push(`"${link.label}" does not fit its arrow`);
  }
  return trouble;
}

describe.each(LESSONS.map((lesson) => [lesson.id, lesson] as const))("the canvas in %s", (_id, lesson) => {
  const scenes = [lesson.startingDesign, ...lesson.steps.flatMap((step) => step.design ?? [])];

  it("has drawings that can be read", () => {
    expect(scenes.flatMap(troubleWith)).toEqual([]);
  });

  it("shows something in every step that does not ask the learner to build from nothing", () => {
    let canvas = lesson.startingDesign;
    const bare = lesson.steps.flatMap((step) => {
      const shown = step.design ?? canvas;
      canvas = step.task?.example ?? shown;
      const empty = shown.nodes.length === 0 && shown.annotations.length === 0;
      return empty && !step.task && !step.widget ? [step.title] : [];
    });
    expect(bare).toEqual([]);
  });
});
