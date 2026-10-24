import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Container from '../../components/layout/Container.jsx';
import { api, errorText } from '../../api/client.js';
import ProductCard from './ProductCard.jsx';
import styles from './Products.module.css';

const SORTS = [
  { value: '', label: 'Newest' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
];

export default function ProductsPage() {
  const [params, setParams] = useSearchParams();
  const [categories, setCategories] = useState([]);
  const [state, setState] = useState({ loading: true });
  const [query, setQuery] = useState(params.get('q') ?? '');
  const page = Number(params.get('page')) || 1;

  useEffect(() => {
    api('/products/categories').then((d) => setCategories(d.categories)).catch(() => {});
  }, []);

  const search = params.toString();
  useEffect(() => {
    setState((s) => ({ ...s, loading: true }));
    api(`/products${search ? `?${search}` : ''}`)
      .then((d) => setState(d))
      .catch((err) => setState({ error: errorText(err) }));
  }, [search]);

  // Changing any filter goes back to page 1.
  function update(changes) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) (v ? next.set(k, v) : next.delete(k));
    if (!('page' in changes)) next.delete('page');
    setParams(next);
  }

  const category = categories.find((c) => c.slug === params.get('category'));
  const pages = state.total ? Math.ceil(state.total / state.pageSize) : 0;
  const heading = params.get('q') ? `Results for “${params.get('q')}”` : category ? category.name : 'All products';

  return (
    <Container>
      <title>{`${heading} · TICSTO`}</title>
      <div className={styles.page}>
        <form
          className={styles.searchBar}
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            update({ q: query.trim() });
          }}
        >
          <label htmlFor="product-search" className="visually-hidden">
            Search products
          </label>
          <input id="product-search" type="search" placeholder="Search TICSTO" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button type="submit" className="btn btn-primary">
            Search
          </button>
        </form>

        <div className={styles.layout}>
          <aside className={styles.filters} aria-label="Filters">
            <label htmlFor="filter-category">Category</label>
            <select id="filter-category" value={params.get('category') ?? ''} onChange={(e) => update({ category: e.target.value })}>
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>

            <form
              className={styles.priceFilter}
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                update({ minPrice: f.get('minPrice').trim(), maxPrice: f.get('maxPrice').trim() });
              }}
            >
              <fieldset>
                <legend>Price (US$)</legend>
                <label htmlFor="min-price" className="visually-hidden">Minimum price</label>
                <input id="min-price" name="minPrice" inputMode="decimal" placeholder="Min" defaultValue={params.get('minPrice') ?? ''} key={`min-${params.get('minPrice')}`} />
                <span aria-hidden="true">–</span>
                <label htmlFor="max-price" className="visually-hidden">Maximum price</label>
                <input id="max-price" name="maxPrice" inputMode="decimal" placeholder="Max" defaultValue={params.get('maxPrice') ?? ''} key={`max-${params.get('maxPrice')}`} />
              </fieldset>
              <button type="submit" className="btn btn-secondary">
                Apply
              </button>
            </form>

            <label htmlFor="sort">Sort by</label>
            <select id="sort" value={params.get('sort') ?? ''} onChange={(e) => update({ sort: e.target.value })}>
              {params.get('q') && <option value="relevance">Best match</option>}
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </aside>

          <section aria-labelledby="results-heading">
            <h1 id="results-heading" className={styles.heading}>
              {heading}
            </h1>
            {state.error && <Alert variant="error" title={state.error} />}
            {state.loading && <p role="status">Loading…</p>}
            {!state.loading && state.products && (
              <p className={styles.count} role="status">
                {state.total === 1 ? '1 product' : `${state.total} products`}
              </p>
            )}
            {state.products?.length === 0 && !state.loading && <p>No products match. Try a different search or filter.</p>}
            {state.products?.length > 0 && (
              <ul className={styles.grid}>
                {state.products.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </ul>
            )}
            {pages > 1 && (
              <nav className={styles.pager} aria-label="Pages">
                <button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>
                  Previous
                </button>
                <span>
                  Page {page} of {pages}
                </span>
                <button type="button" className="btn btn-secondary" disabled={page >= pages} onClick={() => update({ page: String(page + 1) })}>
                  Next
                </button>
              </nav>
            )}
          </section>
        </div>
      </div>
    </Container>
  );
}
