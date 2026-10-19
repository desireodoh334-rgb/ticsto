import { useEffect, useRef, useState } from 'react';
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
  Storefront,
  TShirt,
} from '@phosphor-icons/react';
import { CATEGORY_PHOTOS } from 'virtual:category-photos';
import { useReveal } from '../../hooks/useReveal.js';
import styles from './CategoryGrid.module.css';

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

// Columns by screen width; must match the media queries in CategoryGrid.module.css.
const LAYOUTS = [
  { query: '(min-width: 1367px)', columns: 5 }, // wide desktop
  { query: '(min-width: 1200px)', columns: 4 }, // laptops, 1200–1366px
  { query: '(min-width: 600px)', columns: 3 }, // tablets
];
const columnsNow = () => LAYOUTS.find((l) => window.matchMedia(l.query).matches)?.columns ?? 2;

function useColumns() {
  const [columns, setColumns] = useState(columnsNow);
  useEffect(() => {
    const lists = LAYOUTS.map((l) => window.matchMedia(l.query));
    const update = () => setColumns(columnsNow());
    lists.forEach((m) => m.addEventListener('change', update));
    return () => lists.forEach((m) => m.removeEventListener('change', update));
  }, []);
  return columns;
}

// Surfaces run in diagonal bands (row + column), so neighbouring tiles never
// share a colour, whatever the number of columns.
const TONES = ['red', 'dark', 'light'];
const toneAt = (index, columns) => TONES[(Math.floor(index / columns) + (index % columns)) % TONES.length];

const hasPhoto = new Set(CATEGORY_PHOTOS);

// The API order (the agreed category list), with "Other" always last.
const arrange = (categories) => [...categories.filter((c) => c.slug !== 'other'), ...categories.filter((c) => c.slug === 'other')];

function Tile({ to, label, Icon, tone, photo, index }) {
  const classes = [styles.tile, styles[tone], photo && styles.photo].filter(Boolean).join(' ');
  return (
    <li className={styles.cell} data-reveal style={{ '--reveal-delay': `${(index % 5) * 50}ms` }}>
      <Link to={to} className={classes}>
        {photo ? (
          <img className={styles.photoImg} src={photo} alt={`${label} on TICSTO`} width={600} height={450} loading="lazy" decoding="async" />
        ) : (
          <span className={styles.icon}>
            <Icon weight="duotone" aria-hidden="true" focusable="false" />
          </span>
        )}
        <span className={styles.footer}>
          <span className={styles.label}>{label}</span>
          <span className={styles.arrow} aria-hidden="true">
            <ArrowRight weight="bold" />
          </span>
        </span>
      </Link>
    </li>
  );
}

export default function CategoryGrid({ categories }) {
  const ref = useRef(null);
  const columns = useColumns();
  const list = arrange(categories);
  // A "View all products" tile closes the grid when it exactly fills the last
  // row (with 15 categories: on 4 and 2 columns). Otherwise a button below.
  const viewAllTile = list.length % columns !== 0 && (list.length + 1) % columns === 0;

  // Loaded after the page, so it runs its own reveal-on-scroll.
  useReveal(ref, [categories, viewAllTile]);

  return (
    <>
      <ul ref={ref} className={styles.grid}>
        {list.map((c, i) => (
          <Tile
            key={c.slug}
            to={`/products?category=${c.slug}`}
            label={c.name}
            Icon={ICONS[c.slug] ?? SquaresFour}
            tone={toneAt(i, columns)}
            photo={hasPhoto.has(c.slug) ? `/images/categories/${c.slug}.jpg` : null}
            index={i}
          />
        ))}
        {viewAllTile && <Tile to="/products" label="View all products" Icon={Storefront} tone={toneAt(list.length, columns)} index={list.length} />}
      </ul>
      {!viewAllTile && (
        <p className={styles.viewAll}>
          <Link to="/products" className="btn btn-secondary">
            View all products
          </Link>
        </p>
      )}
    </>
  );
}
