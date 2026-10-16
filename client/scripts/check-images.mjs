// Fails if any image in public/images is 300 KB or larger.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../public/images/', import.meta.url));
const LIMIT = 300 * 1024;
const images = readdirSync(dir).filter((f) => /\.(jpe?g|png|webp|avif)$/i.test(f));
const tooBig = images.filter((f) => statSync(join(dir, f)).size >= LIMIT);

for (const f of images) console.log(`${f.padEnd(16)} ${Math.round(statSync(join(dir, f)).size / 1024)} KB`);
if (tooBig.length) {
  console.error(`\nOver 300 KB: ${tooBig.join(', ')}. Re-export at lower quality or size.`);
  process.exit(1);
}
console.log('\nAll images are under 300 KB.');
