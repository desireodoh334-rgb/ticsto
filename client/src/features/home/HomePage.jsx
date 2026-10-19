import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import Icon from '../../components/Icon.jsx';
import Container from '../../components/layout/Container.jsx';
import { api } from '../../api/client.js';
import { useReveal } from '../../hooks/useReveal.js';
import styles from './HomePage.module.css';

// Photos live in client/public/images (see the README there). Width and height
// are the files' real sizes, so the layout doesn't jump while they load.
const PHOTOS = {
  hero: { src: '/images/hero.jpg', width: 1920, height: 1080, alt: 'African entrepreneurs meeting around a table, discussing business' },
  buyers: { src: '/images/buyers.jpg', width: 1200, height: 900, alt: 'A shopper buying from a local business' },
  sellers: { src: '/images/sellers.jpg', width: 1200, height: 900, alt: 'A small business owner preparing orders' },
  community: { src: '/images/community.jpg', width: 1200, height: 900, alt: 'Entrepreneurs working together' },
};

// Only claims the platform's rules back up: ID-checked shops, reviewed
// listings, payments through TICSTO's checkout, and escrow until shipping.
const TRUST = [
  { icon: 'badge', title: 'Verified sellers', text: 'Every shop is reviewed by the TICSTO team, with a government ID check, before it can sell.' },
  { icon: 'lock', title: 'Secure payments', text: 'You pay once through TICSTO’s checkout, processed by Flutterwave.' },
  { icon: 'shield', title: 'Buyer protection', text: 'Your payment is held, not paid to the seller, until your order ships and the protection period ends.' },
];

const STEPS = {
  buyers: [
    { icon: 'search', title: 'Find what you need', text: 'Browse products from approved shops. Every listing is reviewed before it goes live.' },
    { icon: 'card', title: 'Pay once, safely', text: 'Check out with items from several shops in a single payment.' },
    { icon: 'truck', title: 'Get it delivered', text: 'The seller ships your order. Your money only reaches them after the protection period.' },
  ],
  sellers: [
    { icon: 'idCard', title: 'Apply to sell', text: 'Tell us about your business and verify your identity. We review every application.' },
    { icon: 'tag', title: 'List your products', text: 'Add photos, prices and stock. Each product is reviewed, then goes live for buyers.' },
    { icon: 'wallet', title: 'Ship and get paid', text: 'Ship the order, then get paid in your own currency, minus one simple commission. No commission on shipping.' },
  ],
};

// Mirrors server/src/data/categories.js; shown if the categories can't be loaded.
const FALLBACK_CATEGORIES = [
  ['Fashion', 'fashion'],
  ['Electronics', 'electronics'],
  ['Phones & Accessories', 'phones-accessories'],
  ['Beauty', 'beauty'],
  ['Home & Kitchen', 'home-kitchen'],
  ['Furniture', 'furniture'],
  ['Shoes & Bags', 'shoes-bags'],
  ['Health & Personal Care', 'health-personal-care'],
  ['Baby & Kids', 'baby-kids'],
  ['Sports', 'sports'],
  ['Automotive', 'automotive'],
  ['Books', 'books'],
  ['Food', 'food'],
  ['Agricultural Products', 'agricultural-products'],
  ['Other', 'other'],
].map(([name, slug]) => ({ name, slug }));

function Hero() {
  return (
    <section className={styles.hero} aria-labelledby="hero-title">
      {/* The first thing on screen, so it loads straight away rather than lazily. */}
      <img className={styles.heroImage} src={PHOTOS.hero.src} width={PHOTOS.hero.width} height={PHOTOS.hero.height} alt={PHOTOS.hero.alt} fetchPriority="high" decoding="async" />
      <div className={styles.heroOverlay} aria-hidden="true" />
      <Container className={styles.heroInner}>
        <p className={styles.heroEyebrow}>The marketplace for African business</p>
        <h1 id="hero-title" className={styles.heroTitle}>
          Where African sellers and buyers do business.
        </h1>
        <p className={styles.heroLead}>
          Shop from verified local businesses, or open your own shop. Every payment goes through TICSTO and is held until your order is on its way.
        </p>
        <div className={styles.heroActions}>
          <Link to="/products" className="btn btn-primary">
            Start shopping
          </Link>
          <Link to="/seller" className={`btn ${styles.btnOutlineLight}`}>
            Sell on TICSTO
          </Link>
        </div>
      </Container>
    </section>
  );
}

function TrustStrip() {
  return (
    <section className={styles.trustWrap} aria-labelledby="trust-title">
      <Container>
        <h2 id="trust-title" className="visually-hidden">
          Why TICSTO
        </h2>
        <ul className={styles.trust}>
          {TRUST.map((t, i) => (
            <li key={t.title} data-reveal style={{ '--reveal-delay': `${i * 90}ms` }}>
              <span className={styles.trustIcon}>
                <Icon name={t.icon} size={26} />
              </span>
              <div>
                <h3 className={styles.trustTitle}>{t.title}</h3>
                <p className={styles.trustText}>{t.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

function StepGroup({ id, eyebrow, title, photo, steps, cta, reverse }) {
  return (
    <div className={`${styles.stepGroup} ${reverse ? styles.reverse : ''}`}>
      <div className={styles.stepPhoto} data-reveal>
        <img src={photo.src} width={photo.width} height={photo.height} alt={photo.alt} loading="lazy" decoding="async" />
      </div>
      <div className={styles.stepBody}>
        <p className={styles.eyebrow}>{eyebrow}</p>
        <h3 id={id} className={styles.stepGroupTitle}>
          {title}
        </h3>
        <ol className={styles.steps} aria-labelledby={id}>
          {steps.map((s, i) => (
            <li key={s.title} className={styles.stepCard} data-reveal style={{ '--reveal-delay': `${i * 90}ms` }}>
              <span className={styles.stepIcon}>
                <Icon name={s.icon} />
              </span>
              <div>
                <h4 className={styles.stepTitle}>
                  <span className={styles.stepNumber}>{i + 1}</span> {s.title}
                </h4>
                <p className={styles.stepText}>{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <Link to={cta.to} className={styles.textLink}>
          {cta.label} <Icon name="arrowRight" size={18} />
        </Link>
      </div>
    </div>
  );
}

function HowItWorks() {
  return (
    <section id="how-it-works" className={styles.section} aria-labelledby="how-title">
      <Container>
        <header className={styles.sectionHead} data-reveal>
          <p className={styles.eyebrow}>How it works</p>
          <h2 id="how-title" className={styles.sectionTitle}>
            Simple for buyers. Fair for sellers.
          </h2>
        </header>
        <StepGroup id="how-buyers" eyebrow="For buyers" title="Shop with confidence" photo={PHOTOS.buyers} steps={STEPS.buyers} cta={{ to: '/products', label: 'Browse products' }} />
        <StepGroup id="how-sellers" eyebrow="For sellers" title="Grow your business online" photo={PHOTOS.sellers} steps={STEPS.sellers} cta={{ to: '/seller', label: 'Apply to sell' }} reverse />
      </Container>
    </section>
  );
}

function Categories({ categories }) {
  return (
    <section className={`${styles.section} ${styles.sectionTint}`} aria-labelledby="categories-title">
      <Container>
        <header className={styles.sectionHead} data-reveal>
          <p className={styles.eyebrow}>Categories</p>
          <h2 id="categories-title" className={styles.sectionTitle}>
            Shop by category
          </h2>
        </header>
        <ul className={styles.categoryGrid}>
          {categories.map((c, i) => (
            <li key={c.slug} data-reveal style={{ '--reveal-delay': `${(i % 5) * 60}ms` }}>
              <Link to={`/products?category=${c.slug}`} className={styles.categoryTile}>
                <span className={styles.categoryIcon}>
                  <Icon name={c.slug} size={48} strokeWidth={1.5} />
                </span>
                <span className={styles.categoryName}>{c.name}</span>
                <span className={styles.categoryArrow} aria-hidden="true">
                  <Icon name="arrowRight" size={20} strokeWidth={2.25} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <p className={styles.viewAll}>
          <Link to="/products" className="btn btn-secondary">
            View all products
          </Link>
        </p>
      </Container>
    </section>
  );
}

function SellerCta() {
  return (
    <section className={styles.section} aria-labelledby="sell-title">
      <Container>
        <div className={styles.cta} data-reveal>
          <div className={styles.ctaPhoto}>
            <img src={PHOTOS.community.src} width={PHOTOS.community.width} height={PHOTOS.community.height} alt={PHOTOS.community.alt} loading="lazy" decoding="async" />
          </div>
          <div className={styles.ctaBody}>
            <h2 id="sell-title" className={styles.ctaTitle}>
              Ready to sell on TICSTO?
            </h2>
            <p className={styles.ctaText}>
              Apply online, list your products once you’re approved, and get paid in your own currency. You pay one simple commission on what you sell, and nothing on shipping.
            </p>
            <Link to="/seller" className={`btn ${styles.btnOnBrand}`}>
              Apply to sell
            </Link>
          </div>
        </div>
      </Container>
    </section>
  );
}

export default function HomePage() {
  const ref = useRef(null);
  const [categories, setCategories] = useState(null);

  useEffect(() => {
    api('/products/categories')
      .then((d) => setCategories(d.categories.length ? d.categories : FALLBACK_CATEGORIES))
      .catch(() => setCategories(FALLBACK_CATEGORIES));
  }, []);

  useReveal(ref, [categories]);

  return (
    <div ref={ref}>
      <title>TICSTO · Where African sellers and buyers do business</title>
      <Hero />
      <TrustStrip />
      <HowItWorks />
      <Categories categories={categories ?? FALLBACK_CATEGORIES} />
      <SellerCta />
    </div>
  );
}
