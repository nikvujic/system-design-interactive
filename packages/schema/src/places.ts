import type { Edge, Node } from "./design";
import type { Location } from "./nodes/parts";

/**
 * Round trips across the internet between two places, in milliseconds, by the two places in
 * alphabetical order. Estimates of typical figures; docs/10-accuracy.md compares them with published ones.
 */
const ROUND_TRIPS: Record<string, number> = {
  "asia|asia": 20,
  "europe|europe": 20,
  "north_america|north_america": 20,
  "europe|north_america": 90,
  "asia|north_america": 150,
  "asia|europe": 170,
};

/** The round trip between two places in milliseconds, or `undefined` when either place is not set. */
export function roundTripBetween(a: Location, b: Location): number | undefined {
  if (a === "none" || b === "none") return undefined;
  return ROUND_TRIPS[[a, b].sort().join("|")];
}

/**
 * Where each component runs: its own location when set, else the place of what sends to it when that is
 * a single place (servers behind a load balancer in Europe are in Europe), else not set. Users are not
 * somewhere a component runs, so what only users send to has no place unless it says so.
 */
export function nodePlaces(design: {
  nodes: readonly Node[];
  edges: readonly Edge[];
}): Map<string, Location> {
  const byId = new Map(design.nodes.map((node) => [node.id, node]));
  const places = new Map<string, Location>();
  const visiting = new Set<string>();
  const placeOf = (id: string): Location => {
    const known = places.get(id);
    if (known) return known;
    const node = byId.get(id);
    if (!node) return "none";
    let place: Location = "location" in node && node.type !== "clients" ? node.location : "none";
    // Designs cannot have loops of connections; a draft that does only gets "not set" for some on it.
    if (place === "none" && !visiting.has(id)) {
      visiting.add(id);
      const senders = new Set(
        design.edges
          // Users are not a place, and a database's copy is where it is, not where its primary is.
          .filter(
            (edge) =>
              edge.to === id &&
              byId.get(edge.from)?.type !== "clients" &&
              !(byId.get(edge.from)?.type === "database" && node.type === "database"),
          )
          .map((edge) => placeOf(edge.from)),
      );
      visiting.delete(id);
      if (senders.size === 1) place = [...senders][0]!;
    }
    places.set(id, place);
    return place;
  };
  for (const node of design.nodes) placeOf(node.id);
  return places;
}
