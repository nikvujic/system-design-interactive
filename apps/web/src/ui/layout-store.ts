import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type PanelSide = "left" | "right";

/** The color theme; both use the same tokens (`tokens.css`). */
export type Theme = "dark" | "light";

/** The right panel's tabs: a lesson's or problem guide's steps, and the inspector. */
export type SideTab = "guide" | "inspect";

/** Each side panel's default width and the range it can be dragged within, in pixels. */
export const PANEL_WIDTH: Record<PanelSide, { initial: number; min: number; max: number }> = {
  left: { initial: 248, min: 200, max: 480 },
  right: { initial: 320, min: 260, max: 640 },
};

/** A requested panel width kept within that panel's range, in whole pixels. */
export function clampWidth(side: PanelSide, width: number): number {
  const { min, max } = PANEL_WIDTH[side];
  return Math.round(Math.min(max, Math.max(min, width)));
}

export interface LayoutState {
  leftWidth: number;
  rightWidth: number;
  /** Whether the right panel is folded to a strip. */
  rightCollapsed: boolean;
  setWidth(side: PanelSide, width: number): void;
  resetWidth(side: PanelSide): void;
  setRightCollapsed(collapsed: boolean): void;
  /** The right panel's tab, when it has more than one. Not saved: each visit starts on the steps. */
  sideTab: SideTab;
  setSideTab(tab: SideTab): void;
  theme: Theme;
  setTheme(theme: Theme): void;
}

/**
 * How the editor's panels are arranged, and its theme, saved on the device so the layout stays as the
 * user left it.
 */
export const useLayoutStore = create<LayoutState>()(
  persist(
    (set) => ({
      leftWidth: PANEL_WIDTH.left.initial,
      rightWidth: PANEL_WIDTH.right.initial,
      rightCollapsed: false,
      setWidth: (side, width) =>
        set(
          side === "left" ? { leftWidth: clampWidth(side, width) } : { rightWidth: clampWidth(side, width) },
        ),
      resetWidth: (side) =>
        set(
          side === "left"
            ? { leftWidth: PANEL_WIDTH.left.initial }
            : { rightWidth: PANEL_WIDTH.right.initial },
        ),
      setRightCollapsed: (collapsed) => set({ rightCollapsed: collapsed }),
      sideTab: "guide",
      setSideTab: (tab) => set({ sideTab: tab }),
      theme: "dark",
      setTheme: (theme) => set({ theme }),
    }),
    {
      name: "sdi.layout",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ leftWidth, rightWidth, rightCollapsed, theme }) => ({
        leftWidth,
        rightWidth,
        rightCollapsed,
        theme,
      }),
      // Saved widths from outside the current ranges are brought back inside them, and anything
      // but a known theme means the default one.
      merge: (saved, current) => {
        const state = { ...current, ...(saved as Partial<LayoutState>) };
        return {
          ...state,
          leftWidth: clampWidth("left", Number(state.leftWidth) || PANEL_WIDTH.left.initial),
          rightWidth: clampWidth("right", Number(state.rightWidth) || PANEL_WIDTH.right.initial),
          theme: state.theme === "light" ? "light" : "dark",
        };
      },
    },
  ),
);
