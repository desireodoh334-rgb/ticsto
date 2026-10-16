import { DEFAULT_CATEGORIES } from '../data/categories.js';
import { Category } from '../models/index.js';
import { slugify } from '../utils/slugify.js';

// Adds any missing default categories. Existing ones are left untouched, so
// admin changes (commission overrides, hiding a category) survive re-runs.
export async function seedCategories() {
  let created = 0;
  for (const [i, name] of DEFAULT_CATEGORIES.entries()) {
    const res = await Category.updateOne(
      { slug: slugify(name) },
      { $setOnInsert: { name, slug: slugify(name), sortOrder: (i + 1) * 10, commissionRate: null, isActive: true } },
      { upsert: true }
    );
    created += res.upsertedCount;
  }
  return { created, total: DEFAULT_CATEGORIES.length };
}
