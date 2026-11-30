import type { Design } from "@sdi/schema";
import { create } from "zustand";
import { twoServers } from "../examples";

export interface DesignState {
  /** The design being edited. Always valid: every change keeps it a design `parseDesign` accepts. */
  design: Design;
  /** Saves where a node sits on the canvas. Positions are whole canvas units. */
  moveNode(id: string, position: { x: number; y: number }): void;
  /** Replaces the whole design, for example when loading one. */
  setDesign(design: Design): void;
}

/** The design being edited, shared by the canvas, the controls and (later) the inspector and saving. */
export const useDesignStore = create<DesignState>()((set) => ({
  design: twoServers,
  moveNode: (id, position) =>
    set(({ design }) => ({
      design: {
        ...design,
        nodes: design.nodes.map((node) =>
          node.id === id
            ? { ...node, position: { x: Math.round(position.x), y: Math.round(position.y) } }
            : node,
        ),
      },
    })),
  setDesign: (design) => set({ design }),
}));
