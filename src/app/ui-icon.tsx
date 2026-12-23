import type { ReactNode } from "react";

export type IconName =
  | "grid"
  | "orders"
  | "catalog"
  | "partners"
  | "wallet"
  | "settlements"
  | "settings"
  | "plus"
  | "upload"
  | "store"
  | "api"
  | "bundle"
  | "idCard"
  | "search"
  | "arrowLeft"
  | "arrowRight"
  | "externalLink"
  | "moon"
  | "sun"
  | "close"
  | "message"
  | "whatsapp"
  | "checkCircle"
  | "alertTriangle"
  | "lock";

const iconShapes: Record<IconName, ReactNode> = {
  grid: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>,
  orders: <><path d="M6 3.75h12a1.5 1.5 0 0 1 1.5 1.5v15l-3.5-2-4 2-4-2-3.5 2v-15A1.5 1.5 0 0 1 6 3.75Z" /><path d="M8.5 8h7M8.5 12h7" /></>,
  catalog: <><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="m4.5 7.5 7.5 4.25 7.5-4.25M12 12v9" /></>,
  partners: <><path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20" /><circle cx="10" cy="8" r="3.5" /><path d="M17 11a3.5 3.5 0 0 0 0-6.75M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35" /></>,
  wallet: <><rect x="3" y="5" width="18" height="15" rx="2.5" /><path d="M3 8V6a2 2 0 0 1 2-2h13M16 13h5M16 13a1.5 1.5 0 1 0 0 3h5v-3h-5Z" /></>,
  settlements: <><path d="M7 7h13l-3.5-3.5M17 17H4l3.5 3.5" /><path d="M20 7v4M4 17v-4" /></>,
  settings: <><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" /><path d="m19.4 13.5 1.1.85-1.6 2.8-1.3-.45a7.8 7.8 0 0 1-1.65.95l-.25 1.4h-3.2l-.25-1.4a7.8 7.8 0 0 1-1.65-.95l-1.3.45-1.6-2.8 1.1-.85a7 7 0 0 1 0-1.9l-1.1-.85 1.6-2.8 1.3.45a7.8 7.8 0 0 1 1.65-.95l.25-1.4h3.2l.25 1.4a7.8 7.8 0 0 1 1.65.95l1.3-.45 1.6 2.8-1.1.85a7 7 0 0 1 0 1.9Z" /></>,
  plus: <><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></>,
  upload: <><path d="M12 15V4m0 0L8 8m4-4 4 4" /><path d="M5 14.5v4A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-4" /></>,
  store: <><path d="M4 10v10h16V10M3 5h18l-1.5 5H4.5L3 5Z" /><path d="M9 20v-6h6v6M4.5 10a2.25 2.25 0 0 0 4.5 0 2.25 2.25 0 0 0 4.5 0 2.25 2.25 0 0 0 4.5 0" /></>,
  api: <><path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" /></>,
  bundle: <><rect x="4" y="3" width="16" height="18" rx="2.5" /><path d="M8 7h8M8 11h8M8 15h4" /><circle cx="17" cy="17" r="2" /></>,
  idCard: <><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="11" r="2" /><path d="M5.5 16a3 3 0 0 1 6 0M14 10h4M14 14h4" /></>,
  search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>,
  arrowLeft: <><path d="M19 12H5M12 19l-7-7 7-7" /></>,
  arrowRight: <><path d="M5 12h14M12 5l7 7-7 7" /></>,
  externalLink: <><path d="M13 5h6v6M19 5l-9 9" /><path d="M18 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>,
  moon: <path d="M20.2 15.1A8.5 8.5 0 0 1 8.9 3.8 8.5 8.5 0 1 0 20.2 15.1Z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></>,
  close: <><path d="m6 6 12 12M18 6 6 18" /></>,
  message: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.5-3.2A7.5 7.5 0 1 1 20 11.5Z" /><path d="M9 11.5h.01M12.5 11.5h.01M16 11.5h.01" /></>,
  whatsapp: <><path d="M20.4 11.7a8.4 8.4 0 0 1-12.5 7.4L3.5 20l.9-4.2a8.4 8.4 0 1 1 16-4.1Z" /><path d="M8.4 8.2c.2-.5.4-.5.7-.5h.5c.2 0 .4.1.5.4l.7 1.7c.1.2.1.4-.1.6l-.6.7c-.2.2-.2.4 0 .6.4.7 1.1 1.3 1.8 1.7.3.2.5.2.7-.1l.7-.8c.2-.2.4-.2.6-.1l1.6.8c.3.1.4.3.4.5s-.1 1-.6 1.4c-.5.5-1.3.7-2 .5-1-.3-2.2-.8-3.3-1.8-1-.9-1.7-2.1-1.9-3-.2-.9.1-1.9.4-2.4Z" /></>,
  checkCircle: <><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16.5 9" /></>,
  alertTriangle: <><path d="m10.3 4.5-7 12.1A1.6 1.6 0 0 0 4.7 19h14.6a1.6 1.6 0 0 0 1.4-2.4l-7-12.1a1.9 1.9 0 0 0-3.4 0Z" /><path d="M12 9v4M12 16.5h.01" /></>,
  lock: <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3M12 14v3" /></>,
};

export function Icon({ name, size = 18, strokeWidth = 1.8, className = "" }: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
    >
      {iconShapes[name]}
    </svg>
  );
}
