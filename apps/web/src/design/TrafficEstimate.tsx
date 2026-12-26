import { type TrafficCharge, trafficCharges } from "@sdi/engine";
import type { Design } from "@sdi/schema";
import { useLiveMetrics } from "../canvas/live-store";

export const DEFAULT_ANSWER_KB = 20;

const ANSWER_SIZES = [
  { kb: 2, label: "2 KB, a little data" },
  { kb: DEFAULT_ANSWER_KB, label: "20 KB, a page of text" },
  { kb: 200, label: "200 KB, a photo" },
  { kb: 2000, label: "2 MB, a page full of pictures" },
];

const CHARGE_LABEL: Record<TrafficCharge["kind"], string> = {
  dataOut: "Data sent to users",
  cdn: "CDN",
  loadBalancer: "Load balancer, by data",
  apiGateway: "API gateway, by request",
  queue: "Queue, by request",
  objectStorage: "Object storage, by read",
};

/** An amount with two digits that count, since more would suggest a precision an estimate does not have. */
function roughly(monthly: number): string {
  if (monthly < 1) return "under $1";
  return `$${Number(monthly.toPrecision(2)).toLocaleString("en-US")}`;
}

/** What the traffic of the running simulation would add to the monthly bill, for an assumed size of answers. */
export function TrafficEstimate({
  design,
  answerKb,
  onAnswerKb,
}: {
  design: Design;
  answerKb: number;
  onAnswerKb: (kb: number) => void;
}) {
  const metrics = useLiveMetrics();
  const charges = trafficCharges(design, metrics?.edges ?? [], answerKb);
  const total = charges.reduce((sum, charge) => sum + charge.monthly, 0);
  return (
    <div className="section">
      <span className="caption">Added by traffic</span>
      <label className="field">
        <span className="field-label">Average answer</span>
        <select
          className="select"
          value={answerKb}
          onChange={(event) => onAnswerKb(Number(event.target.value))}
        >
          {ANSWER_SIZES.map(({ kb, label }) => (
            <option key={kb} value={kb}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {charges.length === 0 ? (
        <p className="hint">Run the simulation to see what its traffic would add to the bill.</p>
      ) : (
        <>
          {charges.map((charge) => (
            <div key={charge.kind} className="cost-row" title={charge.explanation}>
              <span>{CHARGE_LABEL[charge.kind]}</span>
              <b>{roughly(charge.monthly)}</b>
            </div>
          ))}
          <div
            className="cost-row"
            style={{ borderTop: "1px solid var(--line)", marginTop: 4, paddingTop: 6 }}
          >
            <span>Total</span>
            <b>about {roughly(total)}/month</b>
          </div>
        </>
      )}
      <p className="hint" style={{ marginTop: 6 }}>
        A rough estimate, if the traffic went on like this day and night. Stored data, backups and data
        between regions come on top.
      </p>
    </div>
  );
}
