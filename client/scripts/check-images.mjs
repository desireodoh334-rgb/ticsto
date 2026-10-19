// Fails if a home page image is too large:
//   public/images/*.jpg             under 300 KB
//   public/images/categories/*.jpg  under 150 KB
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/images/', import.meta.url));
const FOLDERS = [
  { dir: root, limitKb: 300 },
  { dir: join(root, 'categories'), limitKb: 150 },
];

const tooBig = [];
for (const { dir, limitKb } of FOLDERS) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((n) => /\.(jpe?g|png|webp|avif)$/i.test(n))) {
    const kb = statSync(join(dir, f)).size / 1024;
    const name = join(dir, f).slice(root.length);
    console.log(`${name.padEnd(36)} ${Math.round(kb)} KB (limit ${limitKb})`);
    if (kb >= limitKb) tooBig.push(`${name} (${Math.round(kb)} KB, limit ${limitKb} KB)`);
  }
}
if (tooBig.length) {
  console.error(`\nToo large: ${tooBig.join(', ')}. Re-export at lower quality or size.`);
  process.exit(1);
}
console.log('\nAll images are within their size limits.');
