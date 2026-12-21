import type { ClientsNode } from "@sdi/schema";
import { useEffect, useState } from "react";
import { isSettingLocked } from "../problems/locks";
import { useOpenProblem } from "../problems/workspace-store";
import type { SimulationState } from "../simulation/use-simulation";
import { Icon } from "../ui/Icon";

/** Simulated seconds per wall-clock second. */
export const SPEEDS = [0.5, 1, 2, 5, 10, 20] as const;

/**
 * The traffic slider's steps, which it also starts from, and its upper end: fine steps for designs with
 * little traffic, and room for several times the design's own.
 */
export function sliderRange(requestsPerSecond: number): { step: number; max: number } {
  if (requestsPerSecond < 100) return { step: 1, max: 500 };
  if (requestsPerSecond < 1000) return { step: 10, max: 5000 };
  return { step: 100, max: Math.max(10_000, Math.ceil((requestsPerSecond * 5) / 1000) * 1000) };
}

/** Simulated time as `m:ss.s`. */
export function simClock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, "0")}`;
}

type KeyPress = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">;

/** Which run action a key press asks for: Space plays or pauses, R restarts. Keys with modifiers do nothing. */
export function runShortcut(press: KeyPress): "toggle" | "restart" | undefined {
  if (press.ctrlKey || press.metaKey || press.altKey) return undefined;
  if (press.key === " ") return "toggle";
  if (press.key.toLowerCase() === "r") return "restart";
  return undefined;
}

/**
 * Whether a key press belongs to the focused control instead: typing in a field, or Space on a
 * button or select, which the browser already turns into a click.
 */
function belongsToControl(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(target.tagName))
  );
}

/** Space and R control the run from anywhere on the page, except inside form controls. */
export function useRunShortcuts(simulation: SimulationState, running: boolean): void {
  useEffect(() => {
    if (!running) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const action = runShortcut(event);
      if (!action || event.repeat || belongsToControl(event.target)) return;
      event.preventDefault();
      if (action === "restart") simulation.restart();
      else if (simulation.playing) simulation.pause();
      else simulation.play();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [simulation, running]);
}

/**
 * The run dock under the canvas: play, pause and restart, the speed, a traffic slider for each
 * clients node, and the simulated time. Everything else about a node lives in the side panel.
 * Without a runnable design the controls are disabled.
 *
 * A traffic slider is the clients node's request rate. While it is dragged, each value goes straight
 * to the running simulation; when it is released, the rate is saved in the design (one undo step),
 * which the simulation picks up without starting over.
 */
export function RunDock({
  clients,
  running,
  simulation,
  onRateChange,
}: {
  /** The design's clients nodes. */
  clients: ClientsNode[];
  /** Whether the design can run. */
  running: boolean;
  simulation: SimulationState;
  /** Saves a clients node's new request rate in the design. */
  onRateChange: (node: ClientsNode, requestsPerSecond: number) => void;
}) {
  const { speed } = simulation;
  // After an edit that started a new run, the clock carries on as the charts do.
  const time = (simulation.metrics?.timeSeconds ?? 0) + simulation.history.carriedSeconds;

  return (
    <div className="dock" role="toolbar" aria-label="Run">
      <div className="dock-group">
        <button
          type="button"
          className="icon-btn"
          onClick={simulation.restart}
          disabled={!running}
          aria-label="Restart"
          title="Restart from time 0 (R)"
        >
          <Icon name="reset" />
        </button>
        <button
          type="button"
          className="play"
          onClick={simulation.playing ? simulation.pause : simulation.play}
          disabled={!running}
          aria-label={simulation.playing ? "Pause" : "Play"}
          title={simulation.playing ? "Pause (Space)" : "Play (Space)"}
        >
          <Icon name={simulation.playing ? "pause" : "play"} />
        </button>
      </div>
      <span className="divider-v" />
      <select
        className="select mono"
        aria-label="Speed"
        title="Simulated seconds per real second"
        value={speed}
        disabled={!running}
        onChange={(event) => simulation.setSpeed(Number(event.target.value))}
      >
        {SPEEDS.map((s) => (
          <option key={s} value={s}>
            {s}×
          </option>
        ))}
      </select>
      {clients.map((node) => (
        <TrafficSlider
          // A new key when the rate changes from outside (an undo, the side panel) resets the slider.
          key={`${node.id}=${node.requestsPerSecond}`}
          node={node}
          label={clients.length > 1 ? node.id : "Traffic"}
          compact={clients.length > 1}
          disabled={!running}
          onDrag={(rate) => simulation.setRequestsPerSecond(node.id, rate)}
          onRelease={(rate) => onRateChange(node, rate)}
        />
      ))}
      <span className="spacer" />
      {simulation.error && (
        <span role="alert" className="hint" style={{ color: "var(--danger)" }}>
          Simulation error: {simulation.error}
        </span>
      )}
      <span className="divider-v" />
      <div
        className="clock"
        title="Simulated time since the run started, carried on through changes to the components"
      >
        <span>
          <b>{simClock(time)}</b> sim time
        </span>
        <span>{running ? `${speed}× · ${simulation.playing ? "running" : "paused"}` : "not running"}</span>
      </div>
    </div>
  );
}

function TrafficSlider({
  node,
  label,
  compact,
  disabled,
  onDrag,
  onRelease,
}: {
  node: ClientsNode;
  label: string;
  /** With several groups of users: the name and rate above the slider, so they fit side by side. */
  compact: boolean;
  disabled: boolean;
  onDrag: (rate: number) => void;
  onRelease: (rate: number) => void;
}) {
  const [rate, setRate] = useState(node.requestsPerSecond);
  const locked = isSettingLocked(useOpenProblem(), node, "requestsPerSecond");
  const range = sliderRange(node.requestsPerSecond);
  const release = () => {
    if (rate !== node.requestsPerSecond) onRelease(rate);
  };
  return (
    <label
      className={compact ? "traffic compact" : "traffic"}
      title={
        locked
          ? "The problem sets this traffic; your design has to handle it"
          : "Requests per second the clients send; changes apply while running"
      }
    >
      <span className="dock-label">
        {locked && <Icon name="lock" small />} {label}
      </span>
      <input
        type="range"
        min={range.step}
        max={range.max}
        step={range.step}
        value={rate}
        disabled={disabled || locked}
        onChange={(event) => {
          const value = Number(event.target.value);
          setRate(value);
          onDrag(value);
        }}
        onPointerUp={release}
        onKeyUp={release}
      />
      <output>{rate.toLocaleString("en-US")} rps</output>
    </label>
  );
}
