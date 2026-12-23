import type { Design, Lesson, PhasedProblem } from "@sdi/schema";
import { DESIGN_SCHEMA_VERSION } from "@sdi/schema";
import { type ReactNode, useRef, useState } from "react";
import { EXAMPLES } from "../examples";
import { GlossarySheet } from "../learn/GlossarySheet";
import { SANDBOX, useWorkspaceStore } from "../problems/workspace-store";
import { Icon } from "../ui/Icon";
import { useDesignStore } from "./design-store";
import { downloadDesign, readDesignFile } from "./files";

/** An empty canvas. */
const EMPTY_DESIGN: Design = {
  schemaVersion: DESIGN_SCHEMA_VERSION,
  nodes: [],
  edges: [],
  annotations: [],
  links: [],
};

/**
 * The app's top bar: the switch between the sandbox, the lessons and the problems, where you are, undo
 * and redo, and the design's file actions. In the sandbox those are a new design, an example and
 * importing a file; in a problem, going back to its starting design. Exporting works in all of them. While a lesson or
 * problem is being chosen there is no design to act on, so none of these show. The design is also
 * saved in the browser automatically; files are for keeping or sharing designs, and can be run with
 * `pnpm sim run`. Loading replaces the design as one edit, so it can be undone.
 */
export function TopBar({
  design,
  problem,
  lesson,
  onLoad,
  onShare,
  children,
}: {
  design: Design;
  /** The open problem in its current phase, or `undefined` in the sandbox. */
  problem: PhasedProblem | undefined;
  /** The open lesson, if any. */
  lesson?: Lesson | undefined;
  onLoad: (design: Design) => void;
  /** Opens the share sheet; absent while the design cannot run. */
  onShare?: (() => void) | undefined;
  /** Actions at the right end, such as Check solution. */
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const choosing = useWorkspaceStore((state) => state.choosing);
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
        <span className="wordmark-text">System Design Interactive</span>
      </span>
      <span className="divider-v" />
      <ModeSwitch />
      <span className="crumb">
        {choosing ? (
          <>
            {choosing === "lesson" ? "Lessons" : "Problems"} <span className="faint">›</span>{" "}
            <b>choose one from the list</b>
          </>
        ) : problem ? (
          <>
            {problem.track === "own" ? "Your problems" : "Foundations"} <span className="faint">›</span>{" "}
            <b>{problem.title}</b>
          </>
        ) : lesson ? (
          <>
            Lessons <span className="faint">›</span> <b>{lesson.title}</b>
          </>
        ) : (
          <b>Sandbox</b>
        )}
        {!choosing && <span className="faint crumb-saved">· saved on this device</span>}
      </span>
      <span className="spacer" />
      <button
        type="button"
        className="btn btn-ghost"
        onClick={() => setGlossaryOpen(true)}
        title="Every term used in lessons and problems, with its definition"
        aria-label="Glossary"
      >
        <Icon name="book" small />
        <span className="btn-text">Glossary</span>
      </button>
      {glossaryOpen && <GlossarySheet onClose={() => setGlossaryOpen(false)} />}
      {!choosing && (
        <>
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
          {lesson ? null : problem ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => load(problem.startingDesign)}
              title={
                problem.phaseIndex > 0
                  ? "Go back to the design this phase started from (can be undone)"
                  : "Go back to the problem's starting design (can be undone)"
              }
              aria-label="Starting design"
            >
              <Icon name="reset" small />
              <span className="btn-text">Starting design</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => load(EMPTY_DESIGN)}
                title="Start an empty design"
                aria-label="New"
              >
                <Icon name="file" small />
                <span className="btn-text">New</span>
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
                aria-label="Import"
              >
                <Icon name="upload" small />
                <span className="btn-text">Import</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => downloadDesign(design)}
            title="Save the design as a JSON file"
            aria-label="Export"
          >
            <Icon name="download" small />
            <span className="btn-text">Export</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={onShare}
            disabled={!onShare}
            title={onShare ? "Get a link to this design or run" : "A design can be shared once it can run"}
            aria-label="Share"
          >
            <Icon name="external" small />
            <span className="btn-text">Share</span>
          </button>
        </>
      )}
      {children}
      <input
        ref={input}
        type="file"
        aria-label="Design file to import"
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

/** The part of the app open now, as the mode switch shows it. */
type Mode = "sandbox" | "lessons" | "problems";

/** Switches between the free-form sandbox, the lessons and the problems. */
function ModeSwitch() {
  const mode = useWorkspaceStore((state): Mode => {
    if (state.choosing) return state.choosing === "lesson" ? "lessons" : "problems";
    if (state.open === SANDBOX) return "sandbox";
    return state.open.startsWith("lesson:") ? "lessons" : "problems";
  });
  const { openSandbox, chooseLesson, chooseProblem } = useWorkspaceStore.getState();
  return (
    <span className="mode-switch">
      <button type="button" aria-pressed={mode === "sandbox"} onClick={openSandbox}>
        Sandbox
      </button>
      <button type="button" aria-pressed={mode === "lessons"} onClick={chooseLesson}>
        Lessons
      </button>
      <button type="button" aria-pressed={mode === "problems"} onClick={chooseProblem}>
        Problems
      </button>
    </span>
  );
}
