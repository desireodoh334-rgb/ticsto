import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { blogIndex, blogPost, createPost, deletePost, getPost, listPosts, publishPost, robots, sitemap, unpublishPost, updatePost } from './controller.js';

const fields = {
  title: z.string({ error: 'Give the post a title.' }).trim().min(3, 'Give the post a title (at least 3 characters).').max(120, 'Keep the title under 120 characters.'),
  slug: z.string().trim().max(80).optional().transform((v) => v || undefined),
  summary: z.string().trim().max(300, 'Keep the summary under 300 characters.').optional(),
  body: z.string({ error: 'Write the post.' }).min(1, 'Write the post.').max(50_000, 'The post is too long (50,000 characters at most).'),
};
const createSchema = z.object(fields);
const updateSchema = z.object({ title: fields.title.optional(), slug: fields.slug, summary: fields.summary, body: fields.body.optional() });

// Server-rendered pages at the site's root (routed to the API server at
// deployment), and the admin API for writing posts.
export function blogRoutes() {
  const router = Router();
  router.get('/blog', blogIndex);
  router.get('/blog/:slug', blogPost);
  router.get('/sitemap.xml', sitemap);
  router.get('/robots.txt', robots);

  const admin = requireRole('admin');
  router.get('/api/admin/posts', admin, listPosts);
  router.post('/api/admin/posts', admin, validateBody(createSchema), createPost);
  router.get('/api/admin/posts/:id', admin, getPost);
  router.patch('/api/admin/posts/:id', admin, validateBody(updateSchema), updatePost);
  router.post('/api/admin/posts/:id/publish', admin, publishPost);
  router.post('/api/admin/posts/:id/unpublish', admin, unpublishPost);
  router.delete('/api/admin/posts/:id', admin, deletePost);
  return router;
}
