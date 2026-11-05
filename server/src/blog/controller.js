import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Category, Post, Product, Shop } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';
import { slugify } from '../utils/slugify.js';
import { escapeHtml, stripComments } from './markdown.js';
import { blogListPage, notFoundPage, postPage } from './pages.js';

const PAGE_SIZE = 10;
// Pages are server-rendered with inline styles only; no scripts run on them.
const HTML_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
};

// ---- Public, server-rendered ----

export async function blogIndex(req, res) {
  const total = await Post.countDocuments({ status: 'published' });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(req.query.page, 10) || 1));
  const posts = await Post.find({ status: 'published' }).sort({ publishedAt: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE);
  res.set({ ...HTML_HEADERS, 'Cache-Control': 'public, max-age=300' }).send(blogListPage(posts, { page, pages }));
}

export async function blogPost(req, res) {
  const post = await Post.findOne({ slug: String(req.params.slug).toLowerCase(), status: 'published' });
  if (!post) return res.status(404).set(HTML_HEADERS).send(notFoundPage());
  res.set({ ...HTML_HEADERS, 'Cache-Control': 'public, max-age=300' }).send(postPage(post));
}

// Info pages (client/src/content/pages/*.md) that have text yet. Pages still
// "being prepared" (e.g. Terms and Privacy waiting for legal review) are left out.
const INFO_PAGES = ['about', 'contact', 'faq', 'returns', 'terms', 'privacy'];
function infoPagesWithText() {
  return INFO_PAGES.filter((name) => {
    try {
      return stripComments(readFileSync(fileURLToPath(new URL(`../../../client/src/content/pages/${name}.md`, import.meta.url)), 'utf8')).length > 0;
    } catch {
      return false;
    }
  });
}

const iso = (d) => (d ? new Date(d).toISOString().slice(0, 10) : undefined);

// Public pages for search engines: home, products, categories, approved
// products and shops, info pages with text, and published posts.
export async function sitemap(_req, res) {
  const site = env.siteUrl;
  const approvedShops = await Shop.find({ status: 'approved' }, { slug: 1, updatedAt: 1 });
  const [categories, products, posts] = await Promise.all([
    Category.find({ isActive: true }, { slug: 1 }),
    Product.find({ status: 'approved', shop: { $in: approvedShops.map((s) => s._id) } }, { slug: 1, updatedAt: 1 }).limit(45_000),
    Post.find({ status: 'published' }, { slug: 1, updatedAt: 1 }),
  ]);
  const urls = [
    { loc: '/' },
    { loc: '/products' },
    ...categories.map((c) => ({ loc: `/products?category=${encodeURIComponent(c.slug)}` })),
    ...products.map((p) => ({ loc: `/products/${p.id}/${p.slug}`, lastmod: iso(p.updatedAt) })),
    ...approvedShops.map((s) => ({ loc: `/shops/${s.slug}`, lastmod: iso(s.updatedAt) })),
    ...infoPagesWithText().map((name) => ({ loc: `/${name}` })),
    { loc: '/blog' },
    ...posts.map((p) => ({ loc: `/blog/${p.slug}`, lastmod: iso(p.updatedAt) })),
  ];
  const body = urls.map((u) => `<url><loc>${escapeHtml(site + u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n');
  res
    .set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
    .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`);
}

export function robots(_req, res) {
  res
    .set({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
    .send(
      ['User-agent: *', 'Disallow: /admin', 'Disallow: /seller', 'Disallow: /account', 'Disallow: /checkout', 'Disallow: /cart', 'Disallow: /api', '', `Sitemap: ${env.siteUrl}/sitemap.xml`, ''].join('\n')
    );
}

// ---- Admin ----

const validId = (id) => {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, 'Post not found.');
  return id;
};
const adminView = (p) => ({ id: p.id, title: p.title, slug: p.slug, summary: p.summary ?? '', body: p.body, status: p.status, publishedAt: p.publishedAt, createdAt: p.createdAt, updatedAt: p.updatedAt });

async function uniqueSlug(wanted, excludeId) {
  const base = slugify(wanted) || 'post';
  for (let i = 0; i < 50; i++) {
    const slug = i ? `${base}-${i + 1}` : base;
    if (!(await Post.exists({ slug, _id: { $ne: excludeId } }))) return slug;
  }
  throw new HttpError(409, 'Please choose a different title or address.', { slug: 'This address is taken.' });
}

export async function listPosts(_req, res) {
  const posts = await Post.find().sort({ updatedAt: -1 }).limit(500);
  res.json({ posts: posts.map(adminView) });
}

export async function getPost(req, res) {
  const post = await Post.findById(validId(req.params.id));
  if (!post) throw new HttpError(404, 'Post not found.');
  res.json({ post: adminView(post) });
}

export async function createPost(req, res) {
  const { title, slug, summary, body } = req.body;
  const post = await Post.create({ title, slug: await uniqueSlug(slug || title), summary, body, createdBy: req.user._id });
  res.status(201).json({ post: adminView(post) });
}

export async function updatePost(req, res) {
  const post = await Post.findById(validId(req.params.id));
  if (!post) throw new HttpError(404, 'Post not found.');
  const { title, slug, summary, body } = req.body;
  if (title !== undefined) post.title = title;
  if (summary !== undefined) post.summary = summary;
  if (body !== undefined) post.body = body;
  // The address is fixed once published, so shared links keep working.
  if (slug !== undefined && slug !== post.slug) {
    if (post.status === 'published') throw new HttpError(409, 'The address can’t change after a post is published.', { slug: 'Fixed after publishing.' });
    post.slug = await uniqueSlug(slug, post._id);
  }
  post.updatedBy = req.user._id;
  await post.save();
  res.json({ post: adminView(post) });
}

export async function publishPost(req, res) {
  const current = await Post.findById(validId(req.params.id), { publishedAt: 1 });
  // A post published before keeps its first publication date.
  const post =
    current &&
    (await Post.findOneAndUpdate(
      { _id: current._id, status: 'draft' },
      { status: 'published', publishedAt: current.publishedAt ?? new Date(), updatedBy: req.user._id },
      { returnDocument: 'after' }
    ));
  if (!post) throw new HttpError(409, 'Only a draft can be published.');
  res.json({ post: adminView(post) });
}

export async function unpublishPost(req, res) {
  const post = await Post.findOneAndUpdate({ _id: validId(req.params.id), status: 'published' }, { status: 'draft', updatedBy: req.user._id }, { returnDocument: 'after' });
  if (!post) throw new HttpError(409, 'Only a published post can be unpublished.');
  res.json({ post: adminView(post) });
}

export async function deletePost(req, res) {
  const result = await Post.deleteOne({ _id: validId(req.params.id), status: 'draft', publishedAt: { $exists: false } });
  if (!result.deletedCount) throw new HttpError(409, 'Only a draft that was never published can be deleted. Unpublish it instead.');
  res.status(204).end();
}
