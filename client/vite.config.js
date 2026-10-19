import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import categoryPhotos from './plugins/categoryPhotos.js';

export default defineConfig({
  plugins: [react(), categoryPhotos()],
  server: {
    port: 5173,
  },
});
