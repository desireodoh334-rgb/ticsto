import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Container from '../../components/layout/Container.jsx';
import { api } from '../../api/client.js';
import styles from './HomePage.module.css';

const BUYER_STEPS = [
  {
    title: 'Shop approved sellers',
    text: 'Every shop and every product on TICSTO is reviewed before it goes live.',
  },
  {
    title: 'Pay through TICSTO',
    text: 'Prices are in US dollars, with an estimate in your local currency.',
  },
  {
    title: 'Your money is protected',
    text: 'We hold your payment and only release it to the seller after your order ships, with time for you to report a problem.',
  },
];

const SELLER_POINTS = [
  'Open a shop and list your products once your shop is approved.',
  'Get paid in your own currency when each order is complete.',
  'One simple commission on the items you sell, nothing on shipping.',
];

function Categories() {
  const [categories, setCategories] = useState([]);
  useEffect(() => {
    api('/products/categories').then((d) => setCategories(d.categories)).catch(() => {});
  }, []);
  if (!categories.length) return null;
  return (
    <section className={styles.section} aria-labelledby="categories-title">
      <Container>
        <h2 id="categories-title">Shop by category</h2>
        <ul className={styles.categories}>
          {categories.map((c) => (
            <li key={c.slug}>
              <Link to={`/products?category=${c.slug}`} className={styles.category}>
                {c.name}
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

export default function HomePage() {
  return (
    <>
      <title>TICSTO · Buy and sell across Africa</title>
      <section className={styles.hero} aria-labelledby="hero-title">
        <Container className={styles.heroInner}>
          <h1 id="hero-title" className={styles.heroTitle}>
            Buy and sell across Africa with <span className={styles.brand}>TICSTO</span>
          </h1>
          <p className={styles.lead}>
            A marketplace where buyers pay safely and sellers get paid on time.
          </p>
          <div className={styles.actions}>
            <Link to="/products" className="btn btn-primary">
              Start shopping
            </Link>
            <a href="#sell" className="btn btn-secondary">
              Sell on TICSTO
            </a>
          </div>
        </Container>
      </section>

      <Categories />

      <section id="how-it-works" className={styles.section} aria-labelledby="how-title">
        <Container>
          <h2 id="how-title">How TICSTO works</h2>
          <ol className={styles.steps}>
            {BUYER_STEPS.map((step, i) => (
              <li key={step.title} className={styles.card}>
                <span className={styles.stepNumber} aria-hidden="true">
                  {i + 1}
                </span>
                <h3 className={styles.cardTitle}>{step.title}</h3>
                <p className={styles.cardText}>{step.text}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      <section id="sell" className={`${styles.section} ${styles.sell}`} aria-labelledby="sell-title">
        <Container className={styles.sellInner}>
          <div>
            <h2 id="sell-title">Sell on TICSTO</h2>
            <ul className={styles.points}>
              {SELLER_POINTS.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
          <p className={styles.soon}>Seller sign-up opens soon.</p>
        </Container>
      </section>
    </>
  );
}
