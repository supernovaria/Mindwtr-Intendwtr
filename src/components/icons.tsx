// Thin line icons (24 grid), the same weight as the view icons.
export type IconName = 'diary' | 'close' | 'back' | 'forward' | 'check' | 'gift' | 'minus' | 'plus' | 'waiting' | 'arrow' | 'sun' | 'step' | 'caret' | 'pen' | 'list' | 'one' | 'archive' | 'folder' | 'onCalendar' | 'offCalendar';

const PATHS: Record<IconName, React.ReactNode> = {
  diary: (
    <>
      <rect x="4" y="3" width="15" height="18" rx="2" />
      <path d="M8.5 3v18M15.5 12H21" />
    </>
  ),
  close: <path d="M18 6 6 18M6 6l12 12" />,
  back: <path d="m15 18-6-6 6-6" />,
  forward: <path d="m9 18 6-6-6-6" />,
  caret: <path d="m6 9 6 6 6-6" />,
  check: <path d="M20 6 9 17l-5-5" />,
  gift: (
    <>
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5" />
    </>
  ),
  minus: <path d="M5 12h14" />,
  plus: <path d="M5 12h14M12 5v14" />,
  waiting: <path d="M5 22h14M5 2h14M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4a2 2 0 0 0 .6-1.4V2" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  pen: <path d="M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5zM14.500 5.5l4 4" />,
  list: <path d="M4 6h16M4 12h16M4 18h16" />,
  one: (
    <>
      <rect x="4" y="6" width="16" height="12" rx="2" />
    </>
  ),
  archive: (
    <>
      <rect x="3" y="4" width="18" height="5" rx="1" />
      <path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" />
    </>
  ),
  folder: <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.900 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z" />,
  onCalendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4m-7 8.500 2.200 2.200 4.300-4.300" />
    </>
  ),
  offCalendar: (
    <>
      <path d="M8 3v4M16 3v4M3 10h7M14.500 10H21M8.500 5H19a2 2 0 0 1 2 2v10.500M18.500 21H5a2 2 0 0 1-2-2V7a2 2 0 0 1 1-1.700" />
      <path d="m3 3 18 18" />
    </>
  ),
  step: <path d="m7 4 13 8-13 8z" />,
};

export function Icon({ name, size = 16, weight = 1.8 }: { name: IconName; size?: number; weight?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
