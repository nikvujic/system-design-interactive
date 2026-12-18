import { useState } from "react";
import { type ChainPart, chainAvailability, downtimeMinutes } from "./availability";
import { Stepper } from "./Stepper";

const LEVELS = [0.99, 0.999, 0.9995, 0.9999];

/** An availability as a percentage with as many decimals as it needs, such as 99.95%. */
export function nines(availability: number): string {
  if (availability > 0.999995) return "over 99.999%";
  return `${Number((availability * 100).toFixed(3))}%`;
}

/** Minutes of downtime in the unit that reads best: seconds, minutes or hours. */
export function duration(minutes: number): string {
  if (minutes < 1) return `${Math.round(minutes * 60)} s`;
  if (minutes < 10) return `${minutes.toFixed(1)} min`;
  if (minutes < 120) return `${Math.round(minutes)} min`;
  return `${(minutes / 60).toFixed(1)} h`;
}

const PARTS = ["Load balancer", "App server", "Database"] as const;

/**
 * A request path through a load balancer, an app server and a database, every one of which must
 * work. Each part's availability and number of copies can be changed; the path's availability and
 * the downtime it allows per month follow.
 */
export function AvailabilityWidget() {
  const [parts, setParts] = useState<ChainPart[]>([
    { availability: 0.9999, copies: 1 },
    { availability: 0.999, copies: 1 },
    { availability: 0.999, copies: 1 },
  ]);
  const update = (index: number, change: Partial<ChainPart>) =>
    setParts(parts.map((part, i) => (i === index ? { ...part, ...change } : part)));
  const total = chainAvailability(parts);
  return (
    <div className="widget">
      <p className="caption">A request needs all three. Each copy fails independently.</p>
      <ol className="availability-chain">
        {PARTS.map((name, i) => {
          const part = parts[i]!;
          return (
            <li key={name} className="availability-part">
              <b>{name}</b>
              <label className="availability-level">
                <span className="caption">Each copy up</span>
                <select
                  value={part.availability}
                  onChange={(e) => update(i, { availability: Number(e.target.value) })}
                >
                  {LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {nines(level)}
                    </option>
                  ))}
                </select>
              </label>
              <Stepper
                label="Copies"
                value={part.copies}
                min={1}
                max={3}
                onChange={(copies) => update(i, { copies })}
              />
              <span className="figure-readout">{nines(chainAvailability([part]))}</span>
            </li>
          );
        })}
      </ol>
      <p className="widget-verdict" role="status">
        The whole path is up <b>{nines(total)}</b> of the time: about {duration(downtimeMinutes(total))} down
        per month.
      </p>
    </div>
  );
}
