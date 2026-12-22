import { SKETCH_COMPONENTS, type SketchComponent } from "@sdi/schema";
import type { IconName } from "../ui/Icon";

/** How each planned (not simulated) component is named and drawn. */
export const SKETCH_KIND: Record<SketchComponent, { label: string; description: string; icon: IconName }> = {
  cdn: { label: "CDN", description: "Serves files from near the user", icon: "cdn" },
  objectStorage: { label: "Object storage", description: "Holds files and images", icon: "storage" },
  apiGateway: { label: "API gateway", description: "One entry point for many services", icon: "gateway" },
  dns: { label: "DNS", description: "Turns names into addresses", icon: "dns" },
  searchIndex: { label: "Search index", description: "Finds records by their words", icon: "search" },
  externalService: {
    label: "External service",
    description: "Someone else's API, such as payments",
    icon: "external",
  },
  mobileApp: { label: "Mobile app", description: "A client on a phone", icon: "mobile" },
  dataWarehouse: { label: "Data warehouse", description: "Stores history for analysis", icon: "warehouse" },
  logging: { label: "Logging", description: "Collects logs, metrics and traces", icon: "logs" },
};

/**
 * The planned components the palette offers. A CDN, object storage, an API gateway, DNS, a search index
 * and an external service are simulated components now; their planned versions still load and show in older designs,
 * but are no longer offered.
 */
const SIMULATED_NOW = new Set<SketchComponent>([
  "cdn",
  "objectStorage",
  "apiGateway",
  "dns",
  "searchIndex",
  "externalService",
]);
export const DRAWN_ONLY = SKETCH_COMPONENTS.filter((component) => !SIMULATED_NOW.has(component));

/** The id prefix for a planned component: its name in lower case with dashes, such as "object-storage". */
export const sketchIdPrefix = (component: SketchComponent) =>
  SKETCH_KIND[component].label.toLowerCase().replace(/\s+/g, "-");
