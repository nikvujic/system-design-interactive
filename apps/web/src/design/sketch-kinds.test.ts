import { NodeSchema } from "@sdi/schema";
import { expect, it } from "vitest";
import { NODE_KIND } from "./node-kinds";
import { DRAWN_ONLY, SKETCH_KIND } from "./sketch-kinds";

it("offers a component to draw only when there is no simulated one of that name", () => {
  const simulated = NodeSchema.options.map((option) => NODE_KIND[option.shape.type.value].label);
  expect(DRAWN_ONLY.map((component) => SKETCH_KIND[component].label)).toEqual([
    "Mobile app",
    "Data warehouse",
    "Logging",
  ]);
  for (const component of DRAWN_ONLY) expect(simulated).not.toContain(SKETCH_KIND[component].label);
});
