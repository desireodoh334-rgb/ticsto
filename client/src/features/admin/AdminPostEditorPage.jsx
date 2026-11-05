import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import Alert from '../../components/Alert.jsx';
import Markdown from '../../components/Markdown.jsx';
import Field from '../../components/form/Field.jsx';
import { api, errorText } from '../../api/client.js';
import styles from './Admin.module.css';

const HELP = 'Markdown: ## Heading, ### Smaller heading, a blank line between paragraphs, "- " for a list, **bold**, [link text](/products) or [link](https://…).';

// Write or edit a post, with a preview (decision B.1). The byline is always "TICSTO".
export default function AdminPostEditorPage() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const [post, setPost] = useState(isNew ? { title: '', slug: '', summary: '', body: '', status: 'draft' } : null);
  const [preview, setPreview] = useState(false);
  const [state, setState] = useState({});

  useEffect(() => {
    if (isNew) return;
    api(`/admin/posts/${id}`)
      .then((d) => setPost(d.post))
      .catch((err) => setState({ error: errorText(err) }));
  }, [id, isNew]);

  const set = (key) => (e) => setPost((p) => ({ ...p, [key]: e.target.value }));

  async function save(then) {
    setState({ busy: true });
    try {
      const body = { title: post.title, summary: post.summary, body: post.body, ...(post.status === 'draft' && { slug: post.slug }) };
      const d = isNew ? await api('/admin/posts', { method: 'POST', body }) : await api(`/admin/posts/${id}`, { method: 'PATCH', body });
      let saved = d.post;
      if (then) saved = (await api(`/admin/posts/${saved.id}/${then}`, { method: 'POST' })).post;
      setPost(saved);
      setState({ done: then === 'publish' ? 'Published.' : then === 'unpublish' ? 'Unpublished: it’s a draft again.' : 'Saved.' });
      if (isNew) navigate(`/admin/blog/${saved.id}`, { replace: true });
    } catch (err) {
      setState({ error: errorText(err), fields: err.fields });
    }
  }

  async function remove() {
    setState({ busy: true });
    try {
      await api(`/admin/posts/${id}`, { method: 'DELETE' });
      navigate('/admin/blog', { replace: true });
    } catch (err) {
      setState({ error: errorText(err) });
    }
  }

  if (!post) return state.error ? <Alert variant="error" title={state.error} /> : <p role="status">Loading…</p>;
  const published = post.status === 'published';

  return (
    <>
      <title>{`${isNew ? 'New post' : post.title} · Blog · TICSTO`}</title>
      <p>
        <Link to="/admin/blog">← Back to the blog</Link>
      </p>
      <h1>{isNew ? 'New post' : post.title}</h1>
      <p className={styles.muted}>
        {published ? (
          <>
            Published at{' '}
            <a href={`/blog/${post.slug}`} target="_blank" rel="noreferrer">
              /blog/{post.slug}
            </a>
          </>
        ) : (
          'Draft: only admins can see it.'
        )}
      </p>
      {state.done && <Alert variant="success" title={state.done} />}
      {state.error && !state.fields && <Alert variant="error" title={state.error} />}

      <Field label="Title" maxLength={120} required value={post.title} error={state.fields?.title} onChange={set('title')} />
      <Field
        label="Address"
        hint={published ? 'Fixed now that the post is published.' : 'Leave empty to make one from the title. Fixed once published.'}
        maxLength={80}
        value={post.slug}
        disabled={published}
        error={state.fields?.slug}
        onChange={set('slug')}
      />
      <Field label="Summary (for the blog list and search results)" as="textarea" rows={2} maxLength={300} value={post.summary} error={state.fields?.summary} onChange={set('summary')} />

      <div className={styles.tabs} role="group" aria-label="Edit or preview">
        <button type="button" className={styles.tab} aria-pressed={!preview} onClick={() => setPreview(false)}>
          Write
        </button>
        <button type="button" className={styles.tab} aria-pressed={preview} onClick={() => setPreview(true)}>
          Preview
        </button>
      </div>
      {preview ? (
        <article className={styles.card} aria-label="Preview">
          <h2>{post.title || 'Untitled'}</h2>
          <p className={styles.muted}>By TICSTO</p>
          <Markdown source={post.body} />
        </article>
      ) : (
        <Field label="Post" as="textarea" rows={18} hint={HELP} required value={post.body} error={state.fields?.body} onChange={set('body')} />
      )}

      <div className={styles.filterButtons}>
        <button type="button" className="btn btn-secondary" disabled={state.busy} onClick={() => save()}>
          {isNew ? 'Save draft' : 'Save'}
        </button>
        {!published && (
          <button type="button" className="btn btn-primary" disabled={state.busy} onClick={() => save('publish')}>
            Save and publish
          </button>
        )}
        {published && (
          <button type="button" className="btn btn-secondary" disabled={state.busy} onClick={() => save('unpublish')}>
            Unpublish
          </button>
        )}
        {!isNew && !published && !post.publishedAt && (
          <button type="button" className="btn btn-secondary" disabled={state.busy} onClick={remove}>
            Delete draft
          </button>
        )}
      </div>
    </>
  );
}
