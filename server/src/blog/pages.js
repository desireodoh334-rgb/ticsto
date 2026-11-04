import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { escapeHtml, plainText, renderMarkdown } from './markdown.js';

// Server-rendered blog pages (decision 9.9), styled with the site's design
// tokens. They're plain HTML, so they work for search engines and link previews.

function loadTokens() {
  try {
    return readFileSync(fileURLToPath(new URL('../../../client/src/styles/tokens.css', import.meta.url)), 'utf8');
  } catch {
    return ':root{--color-brand:#d62828;--color-text:#1a1a1a;--color-text-muted:#5c5c5c;--color-bg:#ffffff;--color-border:#e0e0e0;}';
  }
}
const TOKENS = loadTokens();

const CSS = `
*{box-sizing:border-box}
body{margin:0;background:var(--color-bg);color:var(--color-text);font-family:var(--font-sans,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif);line-height:1.6}
a{color:var(--color-brand)}
a:hover{color:var(--color-brand-hover,var(--color-brand))}
:focus-visible{outline:3px solid var(--color-focus-ring,var(--color-brand));outline-offset:2px}
.wrap{max-width:760px;margin:0 auto;padding:0 16px}
header{border-bottom:1px solid var(--color-border)}
header .wrap{display:flex;align-items:center;justify-content:space-between;min-height:64px;gap:16px}
.brand{font-weight:800;font-size:1.4rem;letter-spacing:.04em;text-decoration:none;color:var(--color-brand)}
nav a{margin-left:16px;font-weight:600}
main{padding:32px 0 48px}
h1{line-height:1.2;margin:0 0 8px}
.meta{color:var(--color-text-muted);font-size:.95rem;margin:0 0 24px}
.posts{list-style:none;margin:0;padding:0}
.posts li{padding:20px 0;border-bottom:1px solid var(--color-border)}
.posts h2{margin:0 0 4px;font-size:1.3rem}
.posts h2 a{color:var(--color-text);text-decoration:none}
.posts h2 a:hover{text-decoration:underline}
.pager{display:flex;justify-content:space-between;margin-top:24px}
article h2{margin-top:32px}
footer{border-top:1px solid var(--color-border);padding:24px 0;color:var(--color-text-muted);font-size:.9rem}
`;

const date = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });

function layout({ title, description, path, body, type = 'website' }) {
  const site = env.siteUrl;
  const url = `${site}${path}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${escapeHtml(url)}">
<meta property="og:site_name" content="TICSTO">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(url)}">
<style>${TOKENS}${CSS}</style>
</head>
<body>
<header><div class="wrap"><a class="brand" href="${escapeHtml(site)}/">TICSTO</a><nav aria-label="Main"><a href="${escapeHtml(site)}/products">Shop</a><a href="/blog">Blog</a></nav></div></header>
<main><div class="wrap">${body}</div></main>
<footer><div class="wrap">© ${new Date().getFullYear()} TICSTO · <a href="${escapeHtml(site)}/about">About</a> · <a href="${escapeHtml(site)}/contact">Contact</a></div></footer>
</body>
</html>`;
}

export function blogListPage(posts, { page, pages }) {
  const items = posts.length
    ? `<ul class="posts">${posts
        .map((p) => `<li><h2><a href="/blog/${escapeHtml(p.slug)}">${escapeHtml(p.title)}</a></h2><p class="meta">${date(p.publishedAt)} · TICSTO</p><p>${escapeHtml(p.summary || plainText(p.body))}</p></li>`)
        .join('')}</ul>`
    : '<p>No posts yet. Please check back soon.</p>';
  const pager =
    pages > 1
      ? `<nav class="pager" aria-label="Pages">${page > 1 ? `<a href="/blog?page=${page - 1}">← Newer posts</a>` : '<span></span>'}${page < pages ? `<a href="/blog?page=${page + 1}">Older posts →</a>` : ''}</nav>`
      : '';
  return layout({
    title: page > 1 ? `Blog (page ${page}) · TICSTO` : 'Blog · TICSTO',
    description: 'News, tips and stories from TICSTO, the marketplace for African sellers and buyers.',
    path: page > 1 ? `/blog?page=${page}` : '/blog',
    body: `<h1>TICSTO Blog</h1>${items}${pager}`,
  });
}

export function postPage(post) {
  return layout({
    title: `${post.title} · TICSTO Blog`,
    description: post.summary || plainText(post.body),
    path: `/blog/${post.slug}`,
    type: 'article',
    body: `<p><a href="/blog">← All posts</a></p><article><h1>${escapeHtml(post.title)}</h1><p class="meta">By TICSTO · ${date(post.publishedAt)}</p>${renderMarkdown(post.body)}</article>`,
  });
}

export function notFoundPage() {
  return layout({ title: 'Post not found · TICSTO Blog', description: 'This post doesn’t exist or isn’t published.', path: '/blog', body: '<h1>Post not found</h1><p><a href="/blog">See all posts</a></p>' });
}
