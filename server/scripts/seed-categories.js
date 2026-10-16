// Adds the default product categories. Safe to run more than once.
// Run: npm run seed:categories
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { seedCategories } from '../src/services/categorySeed.js';

try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 5000 });
  const { created, total } = await seedCategories();
  console.log(`Categories: ${created} added, ${total - created} already there.`);
} catch (err) {
  console.error(`Could not seed categories (check MONGO_URI in server/.env): ${err.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
