// Fails if a color is hard-coded anywhere in client/src outside styles/tokens.css.
// Colors must come from the design tokens (var(--color-…)).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
const allowed = new Set(['styles/tokens.css']);
const extensions = /\.(css|jsx?|tsx?)$/;
const colorPattern = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/gi;

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (extensions.test(entry.name)) yield path;
  }
}

const problems = [];
for (const file of walk(srcDir)) {
  const rel = relative(srcDir, file).split('\\').join('/');
  if (allowed.has(rel)) continue;
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      for (const match of line.matchAll(colorPattern)) {
        problems.push(`src/${rel}:${i + 1}  ${match[0]}`);
      }
    });
}

if (problems.length) {
  console.error('Hard-coded colors found. Use a token from src/styles/tokens.css instead:');
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log('No hard-coded colors outside src/styles/tokens.css.');
