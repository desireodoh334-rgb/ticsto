import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Component tests (*.spec.jsx) render in jsdom. Plain logic tests (*.test.js)
// run with Node's own test runner (see "test" in package.json).
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.spec.jsx'],
    // The first test pays for loading jsdom and the icon set.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
