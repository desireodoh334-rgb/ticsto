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

// Large tiles (2 columns wide, one row tall) and standard tiles, in order,
// with the surface each one uses: red (brand, white text) · dark (near-black,
// white text) · light (white, border). The standard tones repeat in a pattern
// that keeps same-coloured tiles from touching in the desktop rows.
const LARGE = [
  ['fashion', 'red'],
  ['electronics', 'dark'],
  ['food', 'red'],
];
const STANDARD = [
  ['phones-accessories', 'dark'],
  ['beauty', 'light'],
  ['home-kitchen', 'red'],
  ['furniture', 'light'],
  ['shoes-bags', 'dark'],
  ['health-personal-care', 'light'],
  ['baby-kids', 'light'],
  ['sports', 'red'],
  ['automotive', 'light'],
  ['books', 'dark'],
  ['agricultural-products', 'light'],
  ['other', 'red'],
];

// Rows never mix tile heights, so the grid has no gaps:
//   desktop (6 cols): the 3 large tiles share the first row, then 2 rows of 6
//   tablet  (4 cols): Fashion + Electronics, 3 rows of 4, then Food full width
//   phones  (2 cols): each large tile full width, with 4 standard tiles between
// `phoneOrder` places a large tile before every group of four on phones.
const PLACE = new Map([
  ...LARGE.map(([slug, tone], i) => [slug, { tone, large: true, order: i, phoneOrder: i * 5, last: i === LARGE.length - 1 }]),
  ...STANDARD.map(([slug, tone], i) => [slug, { tone, large: false, order: LARGE.length + i, phoneOrder: Math.floor(i / 4) * 5 + (i % 4) + 1 }]),
]);
const hasPhoto = new Set(CATEGORY_PHOTOS);

// Known categories in this order; any new ones go before "Other".
function arrange(categories) {
  const rank = (c) => PLACE.get(c.slug)?.order ?? PLACE.size - 1.5;
  return [...categories].sort((a, b) => rank(a) - rank(b));
}

function Tile({ category, index }) {
  const place = PLACE.get(category.slug) ?? { tone: 'light', large: false, phoneOrder: 99 };
  const photo = hasPhoto.has(category.slug);
  const Icon = ICONS[category.slug] ?? SquaresFour;
  const classes = [styles.tile, styles[place.tone], place.large && styles.large, photo && styles.photo].filter(Boolean).join(' ');

  return (
    <li
      className={[styles.cell, place.large && styles.cellLarge, place.last && styles.cellLastLarge].filter(Boolean).join(' ')}
      data-reveal
      style={{ '--reveal-delay': `${(index % 6) * 60}ms`, '--phone-order': place.phoneOrder }}
    >
      <Link to={`/products?category=${category.slug}`} className={classes}>
        {photo ? (
          <img
            className={styles.photoImg}
            src={`/images/categories/${category.slug}.jpg`}
            alt={`${category.name} on TICSTO`}
            width={place.large ? 1200 : 600}
            height={place.large ? 700 : 500}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <>
            <span className={styles.icon}>
              <Icon weight="duotone" aria-hidden="true" focusable="false" />
            </span>
            {/* Large tiles: the same icon, faint, tucked into the top-right corner. */}
            {place.large && (
              <span className={styles.watermark} aria-hidden="true">
                <Icon weight="duotone" />
              </span>
            )}
          </>
        )}
        <span className={styles.footer}>
          <span className={styles.label}>{category.name}</span>
          <span className={styles.arrow} aria-hidden="true">
            <ArrowRight weight="bold" />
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
