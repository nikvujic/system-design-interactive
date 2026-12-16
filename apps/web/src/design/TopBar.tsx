import type { Design, Problem } from "@sdi/schema";
import { DESIGN_SCHEMA_VERSION } from "@sdi/schema";
import { type ReactNode, useRef, useState } from "react";
import { EXAMPLES } from "../examples";
import { SANDBOX, useWorkspaceStore } from "../problems/workspace-store";
import { Icon } from "../ui/Icon";
import { useDesignStore } from "./design-store";
import { downloadDesign, readDesignFile } from "./files";

/** An empty canvas. */
const EMPTY_DESIGN: Design = { schemaVersion: DESIGN_SCHEMA_VERSION, nodes: [], edges: [] };

/**
 * The app's top bar: the switch between the sandbox and the problems, where you are, undo and redo,
 * and the design's file actions. In the sandbox those are a new design, an example and importing a
 * file; in a problem, going back to its starting design. Exporting works in both. The design is also
 * saved in the browser automatically; files are for keeping or sharing designs, and can be run with
 * `pnpm sim run`. Loading replaces the design as one edit, so it can be undone.
 */
export function TopBar({
  design,
  problem,
  onLoad,
  children,
}: {
  design: Design;
  /** The open problem, or `undefined` in the sandbox. */
  problem: Problem | undefined;
  onLoad: (design: Design) => void;
  /** Actions at the right end, such as Check solution. */
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const canUndo = useDesignStore((state) => state.past.length > 0);
  const canRedo = useDesignStore((state) => state.future.length > 0);
  const { undo, redo } = useDesignStore.getState();

  const load = (next: Design) => {
    setErrors([]);
    onLoad(next);
  };
  const importFile = async (file: File) => {
    const result = readDesignFile(await file.text());
    if (result.ok) load(result.design);
    else setErrors([`${file.name} is not a design:`, ...result.errors]);
  };

  return (
    <header className="topbar">
      <span className="wordmark">
        <span className="wordmark-mark" aria-hidden="true">
          SD
        </span>
        System Design Interactive
      </span>
      <span className="divider-v" />
      <ModeSwitch />
      <span className="crumb">
        {problem ? (
          <>
            Foundations <span className="faint">›</span> <b>{problem.title}</b>
          </>
        ) : (
          <b>Sandbox</b>
        )}
        <span className="faint">· saved on this device</span>
      </span>
      <span className="spacer" />
      <button
        type="button"
        className="icon-btn"
        onClick={undo}
        disabled={!canUndo}
        aria-label="Undo"
        title="Undo (Ctrl+Z)"
      >
        <Icon name="undo" />
      </button>
      <button
        type="button"
        className="icon-btn"
        onClick={redo}
        disabled={!canRedo}
        aria-label="Redo"
        title="Redo (Ctrl+Shift+Z)"
      >
        <Icon name="redo" />
      </button>
      <span className="divider-v" />
      {problem ? (
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => load(problem.startingDesign)}
          title="Go back to the problem's starting design (can be undone)"
        >
          <Icon name="reset" small />
          Starting design
        </button>
      ) : (
        <>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => load(EMPTY_DESIGN)}
            title="Start an empty design"
          >
            <Icon name="file" small />
            New
          </button>
          <select
            className="select"
            aria-label="Load example"
            value=""
            onChange={(event) => {
              const example = EXAMPLES.find((e) => e.file === event.target.value);
              if (example) load(example.design);
            }}
          >
            <option value="" disabled>
              Load example…
            </option>
            {EXAMPLES.map((example) => (
              <option key={example.file} value={example.file}>
                {example.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            onClick={() => input.current?.click()}
            title="Open a design file"
          >
            <Icon name="upload" small />
            Import
          </button>
        </>
      )}
      <button
        type="button"
        className="btn"
        onClick={() => downloadDesign(design)}
        title="Save the design as a JSON file"
      >
        <Icon name="download" small />
        Export
      </button>
      {children}
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importFile(file);
          // Allow importing the same file again.
          event.target.value = "";
        }}
      />
      {errors.length > 0 && (
        <div role="alert" className="topbar-errors">
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
            <ul className="hint" style={{ margin: 0, paddingLeft: 16, flex: 1 }}>
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
            <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setErrors([])}>
              <Icon name="x" small />
            </button>
          </div>
        </div>
      )}
    </header>
  );
}

/** Switches between the free-form sandbox and the problems. */
function ModeSwitch() {
  const inSandbox = useWorkspaceStore((state) => state.open === SANDBOX && !state.choosingProblem);
  const { openSandbox, chooseProblem } = useWorkspaceStore.getState();
  return (
    <span className="mode-switch">
      <button type="button" aria-pressed={inSandbox} onClick={openSandbox}>
        Sandbox
      </button>
      <button type="button" aria-pressed={!inSandbox} onClick={chooseProblem}>
        Problems
      </button>
    </span>
  );
}
