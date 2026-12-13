import { defineConfig } from 'vite';

// Relative asset URLs are required because the app is packaged inside Android assets.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    modulePreload: { polyfill: false }
  }
});
