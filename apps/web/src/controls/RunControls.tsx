import type { ClientsNode, Design } from "@sdi/schema";
import { useState } from "react";
import type { SimulationState } from "../simulation/use-simulation";
import { Icon } from "../ui/Icon";

/** Simulated seconds per wall-clock second. */
export const SPEEDS = [0.5, 1, 2, 5, 10, 20] as const;

/** The traffic slider goes up to at least this many requests per second. */
const MIN_SLIDER_MAX = 10_000;

/** The slider's upper end: room for several times the design's own traffic. */
export function sliderMax(requestsPerSecond: number): number {
  return Math.max(MIN_SLIDER_MAX, Math.ceil((requestsPerSecond * 5) / 1000) * 1000);
}

/** Simulated time as `m:ss.s`. */
export function simClock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, "0")}`;
}

/**
 * The run dock under the canvas: play, pause and restart, the speed, a traffic slider for each
 * clients node, and the simulated time. Everything about the run lives here; everything about a
 * node lives in the side panel. Without a runnable design the controls are disabled.
 *
 * Remounted for each run (by its `key`), so the speed and sliders start from the design's values.
 * The sliders keep their own value while dragging, so they follow the pointer without waiting for
 * the worker; the worker applies each change from the simulated time it arrives.
 */
export function RunDock({ design, simulation }: { design: Design | undefined; simulation: SimulationState }) {
  const [speed, setSpeed] = useState(1);
  const clients = (design?.nodes ?? []).filter((node): node is ClientsNode => node.type === "clients");
  const running = design !== undefined;
  const time = simulation.metrics?.timeSeconds ?? 0;

  return (
    <div className="dock" role="toolbar" aria-label="Run">
      <div className="dock-group">
        <button
          type="button"
          className="icon-btn"
          onClick={simulation.restart}
          disabled={!running}
          aria-label="Restart"
          title="Restart from time 0"
        >
          <Icon name="reset" />
        </button>
        <button
          type="button"
          className="play"
          onClick={simulation.playing ? simulation.pause : simulation.play}
          disabled={!running}
          aria-label={simulation.playing ? "Pause" : "Play"}
          title={simulation.playing ? "Pause" : "Play"}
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
        onChange={(event) => {
          const value = Number(event.target.value);
          setSpeed(value);
          simulation.setSpeed(value);
        }}
      >
        {SPEEDS.map((s) => (
          <option key={s} value={s}>
            {s}×
          </option>
        ))}
      </select>
      {clients.map((node) => (
        <TrafficSlider
          key={node.id}
          node={node}
          label={clients.length > 1 ? `${node.id} traffic` : "Traffic"}
          onChange={(rate) => simulation.setRequestsPerSecond(node.id, rate)}
        />
      ))}
      <span className="spacer" />
      {simulation.error && (
        <span role="alert" className="hint" style={{ color: "var(--danger)" }}>
          Simulation error: {simulation.error}
        </span>
      )}
      <span className="divider-v" />
      <div className="clock" title="Simulated time since the run started">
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
  onChange,
}: {
  node: ClientsNode;
  label: string;
  onChange: (rate: number) => void;
}) {
  const [rate, setRate] = useState(node.requestsPerSecond);
  return (
    <label className="traffic" title="Requests per second the clients send; changes apply while running">
      <span className="dock-label">{label}</span>
      <input
        type="range"
        min={0}
        max={sliderMax(node.requestsPerSecond)}
        step={100}
        value={rate}
        onChange={(event) => {
          const value = Number(event.target.value);
          setRate(value);
          onChange(value);
        }}
      />
      <output>{rate.toLocaleString("en-US")} rps</output>
    </label>
  );
}
