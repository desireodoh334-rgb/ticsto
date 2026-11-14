// Saves a copy of every collection (and the private uploads) to server/backups/<time>/.
// Read-only: changes nothing in the database. Run in server/:  npm run backup
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const dir = path.resolve('backups', stamp);

async function main() {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 5000, autoIndex: false, autoCreate: false });
  const { EJSON } = mongoose.mongo.BSON;
  fs.mkdirSync(dir, { recursive: true });
  const db = mongoose.connection.db;
  const collections = await db.listCollections().toArray();
  let total = 0;
  for (const { name } of collections) {
    if (name.startsWith('system.')) continue;
    const docs = await db.collection(name).find({}).toArray();
    fs.writeFileSync(path.join(dir, `${name}.json`), EJSON.stringify(docs, undefined, 2, { relaxed: false }));
    console.log(`${name}: ${docs.length}`);
    total += docs.length;
  }
  const uploads = path.resolve(process.env.PRIVATE_UPLOAD_DIR || 'private-uploads');
  if (fs.existsSync(uploads)) fs.cpSync(uploads, path.join(dir, 'private-uploads'), { recursive: true });
  console.log(`\nBackup saved: ${dir}\n${total} records.`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());