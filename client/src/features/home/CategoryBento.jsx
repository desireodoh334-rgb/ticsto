import { useRef } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  Armchair,
  Baby,
  BookOpen,
  BowlFood,
  Car,
  CookingPot,
  DeviceMobile,
  FirstAidKit,
  Handbag,
  Monitor,
  Plant,
  SoccerBall,
  Sparkle,
  SquaresFour,
  TShirt,
} from '@phosphor-icons/react';
import { CATEGORY_PHOTOS } from 'virtual:category-photos';
import { useReveal } from '../../hooks/useReveal.js';
import styles from './CategoryBento.module.css';

// Phosphor icons (MIT), duotone weight, one per category.
const ICONS = {
  fashion: TShirt,
  electronics: Monitor,
  'phones-accessories': DeviceMobile,
  beauty: Sparkle,
  'home-kitchen': CookingPot,
  furniture: Armchair,
  'shoes-bags': Handbag,
  'health-personal-care': FirstAidKit,
  'baby-kids': Baby,
  sports: SoccerBall,
  automotive: Car,
  books: BookOpen,
  food: BowlFood,
  'agricultural-products': Plant,
  other: SquaresFour,
};

// Order and surface for each tile. With the grid's dense packing this order
// places the three large tiles apart (top-left, middle-right, bottom-left on
// desktop) and keeps tiles of the same colour from touching.
//   large: double size (2×2 on tablet/desktop, full width on phones)
//   tone:  red (brand, white text) · dark (near-black, white text) · light (white, border)
const LAYOUT = [
  ['fashion', 'red', true],
  ['phones-accessories', 'dark'],
  ['beauty', 'light'],
  ['home-kitchen', 'light'],
  ['furniture', 'dark'],
  ['shoes-bags', 'light'],
  ['health-personal-care', 'dark'],
  ['electronics', 'red', true],
  ['baby-kids', 'red'],
  ['sports', 'light'],
  ['food', 'dark', true],
  ['automotive', 'light'],
  ['books', 'dark'],
  ['agricultural-products', 'red'],
  ['other', 'light'],
];
const PLACE = new Map(LAYOUT.map(([slug, tone, large], i) => [slug, { tone, large: !!large, order: i }]));
const hasPhoto = new Set(CATEGORY_PHOTOS);

// Known categories in the bento order; any new ones go before "Other".
function arrange(categories) {
  const rank = (c) => PLACE.get(c.slug)?.order ?? LAYOUT.length - 1.5;
  return [...categories].sort((a, b) => rank(a) - rank(b));
}

function Tile({ category, index }) {
  const place = PLACE.get(category.slug) ?? { tone: 'light', large: false };
  const photo = hasPhoto.has(category.slug);
  const Icon = ICONS[category.slug] ?? SquaresFour;
  const classes = [styles.tile, styles[place.tone], place.large && styles.large, photo && styles.photo].filter(Boolean).join(' ');

  return (
    <li className={`${styles.cell} ${place.large ? styles.cellLarge : ''}`} data-reveal style={{ '--reveal-delay': `${(index % 4) * 70}ms` }}>
      <Link to={`/products?category=${category.slug}`} className={classes}>
        {photo ? (
          <img
            className={styles.photoImg}
            src={`/images/categories/${category.slug}.jpg`}
            alt={`${category.name} on TICSTO`}
            width={place.large ? 1200 : 800}
            height={place.large ? 900 : 600}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <>
            <span className={styles.icon}>
              <Icon weight="duotone" size={place.large ? 80 : 64} aria-hidden="true" focusable="false" />
            </span>
            {/* Large tiles: the same icon, oversized and faint, in the top-right corner. */}
            {place.large && (
              <span className={styles.watermark} aria-hidden="true">
                <Icon weight="duotone" size={240} />
              </span>
            )}
          </>
        )}
        <span className={styles.footer}>
          <span className={styles.label}>{category.name}</span>
          <span className={styles.arrow} aria-hidden="true">
            <ArrowRight weight="bold" size={18} />
          </span>
        </span>
      </Link>
    </li>
  );
}

export default function CategoryBento({ categories }) {
  // Loaded after the page, so it runs its own reveal-on-scroll.
  const ref = useRef(null);
  useReveal(ref, [categories]);
  return (
    <ul ref={ref} className={styles.bento}>
      {arrange(categories).map((c, i) => (
        <Tile key={c.slug} category={c} index={i} />
      ))}
    </ul>
  );
}
