import { Link } from 'react-router';
import { imageUrl } from '../../utils/images.js';
import { formatUsd } from '../../utils/money.js';
import styles from './Products.module.css';

export const productPath = (p) => `/products/${p.id}/${p.slug}`;

export default function ProductCard({ product }) {
  const image = product.images[0];
  return (
    <li className={styles.card}>
      <Link to={productPath(product)} className={styles.cardLink}>
        <div className={styles.cardImage}>
          {image ? <img src={imageUrl(image.url, { width: 400, height: 400, crop: 'fill' })} alt="" loading="lazy" /> : <span>No photo</span>}
        </div>
        <span className={styles.cardTitle}>{product.title}</span>
      </Link>
      <span className={styles.cardPrice}>{formatUsd(product.priceUsdCents)}</span>
      {product.shop && <span className={styles.cardShop}>{product.shop.name}</span>}
      {product.stock === 0 && <span className={styles.cardStock}>Out of stock</span>}
    </li>
  );
}
