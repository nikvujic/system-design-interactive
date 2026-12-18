/**
 * Availability arithmetic for the availability lesson: how parts in a chain and spare copies combine,
 * and how incidents spend an error budget. Failures of different parts and copies are assumed to be
 * independent, which real failures often are not.
 */

/** The period an availability target is measured over. */
export const DAYS_PER_PERIOD = 30;
const MINUTES_PER_PERIOD = DAYS_PER_PERIOD * 24 * 60;

export interface ChainPart {
  /** Share of the time one copy works, from 0 to 1. */
  availability: number;
  /** Identical copies, any one of which can do the job. */
  copies: number;
}

/**
 * Availability of a request path that needs every part to work, where a part with copies works as
 * long as at least one copy does.
 */
export function chainAvailability(parts: readonly ChainPart[]): number {
  return parts.reduce((total, part) => total * (1 - (1 - part.availability) ** part.copies), 1);
}

/** Minutes per period a system may be down and still meet this availability. */
export function downtimeMinutes(availability: number): number {
  return (1 - availability) * MINUTES_PER_PERIOD;
}

export interface Incident {
  minutes: number;
  /** Share of requests that failed during the incident, from 0 to 1. */
  failingShare: number;
}

/**
 * Error budget spent by these incidents, in minutes of complete outage: ten minutes with a tenth of
 * requests failing spend as much as one minute with all of them failing.
 */
export function budgetUsed(incidents: readonly Incident[]): number {
  return incidents.reduce((total, incident) => total + incident.minutes * incident.failingShare, 0);
}
