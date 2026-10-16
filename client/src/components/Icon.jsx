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
  // Categories
  fashion: 'M8 3 3 6l2 5 2-1v11h10V10l2 1 2-5-5-3c-.5 1.7-2 3-4 3S8.5 4.7 8 3Z',
  electronics: 'M3 5h18v11H3zM9 20h6M12 16v4',
  'phones-accessories': 'M7 2h10v20H7zM11 18h2',
  beauty: 'M9 21h6V11H9zM10 11V7l4-3v7M8 21h8',
  'home-kitchen': 'M4 10h16v3a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6v-3ZM2 10h20M9 6c0-1 1-1.5 1-2.5M14 6c0-1 1-1.5 1-2.5',
  furniture: 'M5 11V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v4M3 11h18v5H3zM5 16v3M19 16v3',
  'shoes-bags': 'M5 8h14l1 13H4L5 8ZM9 8V6a3 3 0 0 1 6 0v2',
  'health-personal-care': 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10ZM12 10v4M10 12h4',
  'baby-kids': 'M12 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM9.5 7.5h.01M14.5 7.5h.01M10 10c1 .8 3 .8 4 0M8 13l-2 8M16 13l2 8',
  sports: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7l4 3-1.5 4.5h-5L8 10l4-3ZM12 3v4M21 10l-5 0M3 10h5M9.5 14.5 7 19M14.5 14.5 17 19',
  automotive: 'M3 13l2-5a2 2 0 0 1 2-1.4h10A2 2 0 0 1 19 8l2 5v4H3v-4ZM3 13h18M7 17v2M17 17v2M7 15h.01M17 15h.01',
  books: 'M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4V4ZM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6V4Z',
  food: 'M3 11h18a9 9 0 0 1-18 0ZM12 3v4M8 5l1 3M16 5l-1 3',
  'agricultural-products': 'M12 21V10M12 10c0-3.5 2.5-6 7-6 0 4.5-2.5 7-7 6ZM12 14c0-3-2-5-6-5 0 4 2 5.5 6 5ZM6 21h12',
  other: 'M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z',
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
