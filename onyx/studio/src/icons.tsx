const PATHS = {
  menu: "M4 7h16M4 12h16M4 17h16",
  sliders: "M4 7h9M17 7h3M4 17h3M11 17h9M13 5v4M7 15v4",
  close: "M6 6l12 12M18 6L6 18",
  send: "M12 19V5M6 11l6-6 6 6",
  stop: "M7 7h10v10H7z",
  mic: "M12 4a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V7a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3",
  phone:
    "M5 4h4l1.5 4.5L8 10.5a11 11 0 0 0 5.5 5.5l2-2.5L20 15v4a1.5 1.5 0 0 1-1.6 1.5C10.800 20 4 13.200 3.500 5.600A1.500 1.500 0 0 1 5 4z",
  attach: "M20 11.500l-8 8a5 5 0 0 1-7-7l8.500-8.500a3.300 3.300 0 0 1 4.700 4.700L9.700 17.200a1.600 1.600 0 0 1-2.300-2.300l7.600-7.600",
  volume: "M5 10v4h3l4 4V6L8 10H5zM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11",
  chart: "M5 20V10M12 20V4M19 20v-7",
  refresh: "M20 12a8 8 0 1 1-2.300-5.700M20 4v4h-4",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  upload: "M12 16V5M7 9l5-5 5 5M5 20h14",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  external: "M14 5h5v5M19 5l-8 8M11 6H5v13h13v-6",
  plus: "M12 5v14M5 12h14",
  down: "M6 9l6 6 6-6",
  up: "M6 15l6-6 6 6",
  right: "M9 6l6 6-6 6",
  more: "M5.200 12a.6.6 0 1 0 1.200 0a.6.6 0 1 0-1.200 0M11.400 12a.6.6 0 1 0 1.200 0a.6.6 0 1 0-1.200 0M17.600 12a.6.6 0 1 0 1.200 0a.6.6 0 1 0-1.200 0",
  check: "M5 12.500l4.500 4.500L19 7.500",
  folder: "M3.500 6h6l2 2.500h9V19h-17z",
  file: "M7 3.500h7l4 4V20.500H7zM14 3.500v4h4",
  chat: "M4 5h16v11H9l-5 4z",
  book: "M12 6.500C10 5 7 4.500 4 5v13c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500V5c-3-.5-6 0-8 1.500zM12 6.500V19",
  eye: "M2.500 12S6 6.500 12 6.500 21.500 12 21.500 12 18 17.500 12 17.500 2.500 12 2.500 12zM12 14.500A2.500 2.500 0 1 0 12 9.500a2.500 2.500 0 0 0 0 5z",
  screen: "M3.500 5h17v11h-17zM9 20h6M12 16v4",
  scan: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 9h8M8 12h8M8 15h5",
  brush: "M19.500 4.500L10 14M10 14a3 3 0 0 0-4.200 1.200C5.200 16.700 4.500 18.500 3.500 19.500c2.500.5 6 .3 7.300-1.300A3 3 0 0 0 10 14z",
  video: "M4 7.500h11v9H4zM15 10.500l5-2.500v8l-5-2.500",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "h-5 w-5" }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
