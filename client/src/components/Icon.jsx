// Simple 24×24 line icons, drawn in currentColor.
const PATHS = {
  shield: 'M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3Zm-3.5 9 2.5 2.5 4.5-5',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 15v2',
  badge: 'M12 2.5l2.4 1.8 3-.1.9 2.9 2.4 1.8-1 2.9 1 2.8-2.4 1.8-.9 2.9-3-.1L12 21l-2.4-1.8-3 .1-.9-2.9-2.4-1.8 1-2.8-1-2.9 2.4-1.8.9-2.9 3 .1L12 2.5Zm-3 9.5 2 2 4-4',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM20 20l-4.6-4.6',
  card: 'M3 6h18v12H3zM3 10h18M7 15h4',
  truck: 'M2 6h11v10H2zM13 10h4l4 3v3h-8M6.5 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM17.5 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  idCard: 'M3 5h18v14H3zM7 10a2 2 0 1 0 4 0 2 2 0 0 0-4 0ZM5.5 16c.6-1.6 1.8-2.5 3.5-2.5s2.9.9 3.5 2.5M14 9h4M14 13h4',
  tag: 'M3 12V4h8l10 10-8 8L3 12ZM7.5 8.5h.01',
  wallet: 'M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm0 0 13-3v3M16 13.5h2',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
};

export default function Icon({ name, size = 24, className, strokeWidth = 1.75 }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name] ?? PATHS.other} />
    </svg>
  );
}
