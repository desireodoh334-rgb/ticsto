import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Lists the category photos in public/images/categories as a module:
//   import { CATEGORY_PHOTOS } from 'virtual:category-photos';
//   CATEGORY_PHOTOS  // e.g. ['fashion', 'food']
// so the home page only requests photos that exist (no 404s for missing ones).
// The dev server picks up added or removed photos automatically.
const ID = 'virtual:category-photos';
const RESOLVED = `\0${ID}`;
const DIR = fileURLToPath(new URL('../public/images/categories/', import.meta.url));

function slugs() {
  try {
    return readdirSync(DIR)
      .filter((f) => /^[a-z0-9-]+\.jpg$/.test(f))
      .map((f) => f.replace(/\.jpg$/, ''))
      .sort();
  } catch {
    return [];
  }
}

export default function categoryPhotos() {
  return {
    name: 'ticsto-category-photos',
    resolveId: (id) => (id === ID ? RESOLVED : undefined),
    load: (id) => (id === RESOLVED ? `export const CATEGORY_PHOTOS = ${JSON.stringify(slugs())};` : undefined),
    configureServer(server) {
      server.watcher.add(DIR);
      const refresh = (file) => {
        if (!file.startsWith(DIR)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', refresh);
      server.watcher.on('unlink', refresh);
    },
  };
}
