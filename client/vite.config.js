import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import categoryPhotos from './plugins/categoryPhotos.js';

export default defineConfig({
  plugins: [react(), categoryPhotos()],
  server: {
    port: 5173,
    // The blog, sitemap.xml and robots.txt are server-rendered by the API
    // (decision 9.9); in development they're passed through to it here, so
    // they open on the same address as the app. Production routes them the
    // same way (step 11).
    proxy: {
      '/blog': 'http://localhost:5000',
      '/sitemap.xml': 'http://localhost:5000',
      '/robots.txt': 'http://localhost:5000',
    },
  },
});
