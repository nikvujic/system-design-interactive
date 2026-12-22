import type { Node } from "@sdi/schema";

/**
 * Line icons on a 24px grid, drawn with a 1.5px stroke in the current text color. Component icons are
 * generic shapes (a cylinder for a database, split arrows for a load balancer), not any cloud
 * provider's icons.
 */
const PATHS = {
  clients: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5" />
      <path d="M15.5 5.3a3 3 0 0 1 0 5.4" />
      <path d="M17.5 14.4c1.6.8 2.7 2.4 3 4.6" />
    </>
  ),
  lb: (
    <>
      <circle cx="5" cy="12" r="2" />
      <circle cx="19" cy="5" r="2" />
      <circle cx="19" cy="12" r="2" />
      <circle cx="19" cy="19" r="2" />
      <path d="M7 12h10M7 11l10-5.3M7 13l10 5.3" />
    </>
  ),
  server: (
    <>
      <rect x="4" y="4" width="16" height="7" rx="1.5" />
      <rect x="4" y="13" width="16" height="7" rx="1.5" />
      <path d="M8 7.5h.01M8 16.5h.01M12 7.5h5M12 16.5h5" />
    </>
  ),
  database: (
    <>
      <ellipse cx="12" cy="5.5" rx="7" ry="2.5" />
      <path d="M5 5.5v13c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-13" />
      <path d="M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5" />
    </>
  ),
  nosql: (
    <>
      <circle cx="12" cy="12" r="7.5" strokeDasharray="3 2.5" />
      <circle cx="12" cy="4.5" r="2.5" />
      <circle cx="5.5" cy="15.8" r="2.5" />
      <circle cx="18.5" cy="15.8" r="2.5" />
    </>
  ),
  cache: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="1.5" />
      <path d="M9 2.5v3.5M12 2.5v3.5M15 2.5v3.5M9 18v3.5M12 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5" />
      <path d="M12.7 8.8 10.5 12.3h3l-2.2 3.4" />
    </>
  ),
  queue: (
    <>
      <rect x="3" y="6" width="4" height="12" rx="1" />
      <rect x="9" y="6" width="4" height="12" rx="1" />
      <rect x="15" y="6" width="4" height="12" rx="1" strokeDasharray="2 2" />
    </>
  ),
  function: (
    <>
      <path d="M15.5 4.5c-2.5-.6-4 .5-4.5 3L9.5 17c-.4 2.4-1.9 3.2-4 2.5" />
      <path d="M8 10.5h7" />
      <path d="M14.5 14l4 4.5M18.5 14l-4 4.5" />
    </>
  ),
  stream: (
    <>
      <path d="M3 6.5h13M3 12h13M3 17.5h13" />
      <path d="M17.5 4.5 20 6.5l-2.5 2M17.5 10 20 12l-2.5 2M17.5 15.5 20 17.5l-2.5 2" />
    </>
  ),
  worker: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
    </>
  ),
  cdn: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.3 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.3-3.5-8.5s1.1-6.1 3.5-8.5z" />
    </>
  ),
  storage: (
    <>
      <path d="M4 7h16l-1.6 12.2a2 2 0 0 1-2 1.8H7.6a2 2 0 0 1-2-1.8z" />
      <ellipse cx="12" cy="7" rx="8" ry="2.5" />
    </>
  ),
  dns: (
    <>
      <rect x="3.5" y="4.5" width="17" height="6" rx="1.5" />
      <rect x="3.5" y="13.5" width="17" height="6" rx="1.5" />
      <path d="M7 7.5h4M7 16.5h4M16.5 7.5h.01M16.5 16.5h.01" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </>
  ),
  external: (
    <>
      <path d="M13 4.5h6.5V11M19.5 4.5 11 13" />
      <path d="M17 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1H10" />
    </>
  ),
  mobile: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M11 17.5h2" />
    </>
  ),
  warehouse: (
    <>
      <path d="M3.5 9.5 12 4l8.5 5.5V20h-17z" />
      <path d="M7.5 20v-6.5h9V20M7.5 16.5h9" />
    </>
  ),
  logs: (
    <>
      <path d="M5 4.5h14v15H5z" />
      <path d="M8 8.5h8M8 12h3.5l1.5-2 1.5 4 1-2H16M8 15.5h5" />
    </>
  ),
  gateway: (
    <>
      <path d="M12 3 4.5 6v5.5c0 4.3 3.1 8 7.5 9.5 4.4-1.5 7.5-5.2 7.5-9.5V6z" />
      <path d="M9 12h6M13 9.5 15.5 12 13 14.5" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9.5" rx="1.5" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  play: <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />,
  pause: <path d="M8.5 5.5v13M15.5 5.5v13" strokeWidth="2.6" />,
  reset: (
    <>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" />
      <path d="M4.5 4.5v4h4" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" strokeWidth="2" />,
  x: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" strokeWidth="2" />,
  warn: (
    <>
      <path d="M12 4 2.8 19.5h18.4z" />
      <path d="M12 10v4.2M12 17.2h.01" strokeWidth="1.8" />
    </>
  ),
  fail: (
    <>
      <path d="M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3z" />
      <path d="m9.2 9.2 5.6 5.6M14.8 9.2l-5.6 5.6" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  duplicate: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  minus: <path d="M5 12h14" />,
  fit: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  undo: (
    <>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </>
  ),
  redo: (
    <>
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </>
  ),
  download: <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14" />,
  upload: <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 20h14" />,
  book: (
    <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z" />
  ),
  hint: (
    <>
      <path d="M9 18h6M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z" />
    </>
  ),
  chevd: <path d="m6 9 6 6 6-6" />,
  chevu: <path d="m6 15 6-6 6 6" />,
  panel: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="1.5" />
      <path d="M15 4.5v15" />
    </>
  ),
  file: (
    <>
      <path d="M6 3.5h8l4 4v13H6z" />
      <path d="M14 3.5v4h4M12 11v6M9 14h6" />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 7h15M10 4h4M6.5 7l1 13h9l1-13" />
      <path d="M10 11v5M14 11v5" />
    </>
  ),
  edit: (
    <>
      <path d="M4.5 19.5l1-4.5L16 4.5l3.5 3.5L9 18.5z" />
      <path d="M13.5 7l3.5 3.5" />
    </>
  ),
} as const;

export type IconName = keyof typeof PATHS;

/** The icon for each kind of component. */
export const NODE_ICON: Record<Node["type"], IconName> = {
  clients: "clients",
  load_balancer: "lb",
  server: "server",
  server_group: "server",
  function: "function",
  dns: "lb",
  database: "database",
  nosql_database: "nosql",
  search_index: "search",
  cache: "cache",
  queue: "queue",
  stream: "stream",
  worker: "worker",
  cdn: "cdn",
  object_storage: "storage",
  api_gateway: "gateway",
  external_service: "external",
};

/** A decorative icon; buttons that hold only an icon carry their own `aria-label`. */
export function Icon({ name, small = false }: { name: IconName; small?: boolean }) {
  return (
    <svg
      className={small ? "icon icon-sm" : "icon"}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
