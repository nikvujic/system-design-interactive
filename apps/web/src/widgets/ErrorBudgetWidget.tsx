import { useState } from "react";
import { duration, nines } from "./AvailabilityWidget";
import { budgetUsed, downtimeMinutes, type Incident } from "./availability";

const TARGETS = [0.99, 0.995, 0.999, 0.9995, 0.9999];

const INCIDENTS: (Incident & { id: string; label: string })[] = [
  { id: "release", label: "A bad release: every request fails for 15 minutes", minutes: 15, failingShare: 1 },
  { id: "failover", label: "A database failover: 2 minutes of errors", minutes: 2, failingShare: 1 },
  {
    id: "server",
    label: "One server in ten misbehaves for 3 hours: 10% of requests fail",
    minutes: 180,
    failingShare: 0.1,
  },
  {
    id: "dependency",
    label: "A slow dependency for a whole day: 1% of requests time out",
    minutes: 1440,
    failingShare: 0.01,
  },
];

/**
 * A month's error budget for a chosen availability target, and how much of it a chosen set of
 * incidents spends, as a bar and in minutes of complete outage.
 */
export function ErrorBudgetWidget() {
  const [target, setTarget] = useState(0.999);
  const [chosen, setChosen] = useState<string[]>(["release"]);
  const budget = downtimeMinutes(target);
  const used = budgetUsed(INCIDENTS.filter((incident) => chosen.includes(incident.id)));
  const share = used / budget;
  return (
    <div className="widget">
      <label className="availability-level">
        <span className="caption">Target: requests that succeed, over 30 days</span>
        <select value={target} onChange={(e) => setTarget(Number(e.target.value))}>
          {TARGETS.map((value) => (
            <option key={value} value={value}>
              {nines(value)}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="widget-choices">
        <legend className="caption">This month's incidents</legend>
        {INCIDENTS.map((incident) => (
          <label key={incident.id} className="widget-check">
            <input
              type="checkbox"
              checked={chosen.includes(incident.id)}
              onChange={(e) =>
                setChosen(
                  e.target.checked ? [...chosen, incident.id] : chosen.filter((id) => id !== incident.id),
                )
              }
            />
            <span>{incident.label}</span>
          </label>
        ))}
      </fieldset>
      <div className="budget-bar" aria-hidden="true">
        <span
          className={`budget-fill${share > 1 ? " over" : share > 0.75 ? " high" : ""}`}
          style={{ width: `${Math.min(100, share * 100)}%` }}
        />
      </div>
      <p className={share > 1 ? "widget-verdict bad" : "widget-verdict ok"} role="status">
        Budget {duration(budget)} of full outage; used {duration(used)} ({Math.round(share * 100)}%).
        {share > 1
          ? " The target is missed: time to stop releasing features and spend the effort on reliability."
          : ` ${duration(budget - used)} left for risky changes this month.`}
      </p>
    </div>
  );
}
