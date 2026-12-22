import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./ui/tokens.css";
import "./ui/base.css";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { useDesignStore } from "./design/design-store";
import { useWorkspaceStore } from "./problems/workspace-store";
import { readSharedCode, sharedCode } from "./share/share-link";
import { BrokenLink, Viewer } from "./share/Viewer";

const element = document.getElementById("root");
if (!element) throw new Error("Missing #root element in index.html");
const root = createRoot(element);
const show = (page: ReactNode) => root.render(<StrictMode>{page}</StrictMode>);

/** Shows the editor at the app's plain address, so reloading does not go back to a link's run. */
function openApp() {
  history.replaceState(null, "", location.pathname + location.search);
  show(<App />);
}

/** Shows the run in the address if a link holds one, and the editor otherwise. */
async function open() {
  const code = sharedCode(location.hash);
  if (code === undefined) {
    show(<App />);
    return;
  }
  const result = await readSharedCode(code);
  if (!result.ok) {
    show(<BrokenLink errors={result.errors} onOpenApp={openApp} />);
    return;
  }
  show(
    <Viewer
      // A new run when another link is opened in the same tab.
      key={code}
      run={result.run}
      onEdit={(design) => {
        useWorkspaceStore.getState().openSandbox();
        useDesignStore.getState().setDesign(design);
        openApp();
      }}
    />,
  );
}

void open();
window.addEventListener("hashchange", () => void open());
