import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./ui/tokens.css";
import "./ui/base.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { type Theme, useLayoutStore } from "./ui/layout-store";

// Set before the first render, so a light theme does not flash dark while the app loads.
const applyTheme = (theme: Theme) => {
  document.documentElement.dataset.theme = theme;
};
applyTheme(useLayoutStore.getState().theme);
useLayoutStore.subscribe((state) => applyTheme(state.theme));

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element in index.html");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
