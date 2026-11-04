import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import Alert from '../../components/Alert.jsx';
import { api, errorText } from '../../api/client.js';
import { formatDate } from '../../utils/money.js';
import styles from './Admin.module.css';

// Blog posts (decision B.1). Published posts are at /blog/<address>.
export default function AdminBlogPage() {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    api('/admin/posts')
      .then((d) => setState({ posts: d.posts }))
      .catch((err) => setState({ error: errorText(err) }));
  }, []);
  const posts = state.posts ?? [];
  return (
    <>
      <title>Blog · TICSTO</title>
      <h1 className={styles.heading}>Blog</h1>
      <p>
        <Link to="/admin/blog/new" className="btn btn-primary">
          Write a post
        </Link>{' '}
        <a href="/blog" target="_blank" rel="noreferrer">
          See the blog
        </a>
      </p>
      {state.loading && <p role="status">Loading…</p>}
      {state.error && <Alert variant="error" title={state.error} />}
      {state.posts && posts.length === 0 && <p className={styles.empty}>No posts yet.</p>}
      {posts.length > 0 && (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Title</th>
                <th scope="col">Status</th>
                <th scope="col">Updated</th>
              </tr>
            </thead>
            <tbody>
              {posts.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link to={`/admin/blog/${p.id}`}>{p.title}</Link>
                    <br />
                    <span className={styles.muted}>/blog/{p.slug}</span>
                  </td>
                  <td>{p.status === 'published' ? `Published ${formatDate(p.publishedAt)}` : 'Draft'}</td>
                  <td>{formatDate(p.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
