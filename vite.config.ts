import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base: './' makes the built assets use relative paths so the app works
// when hosted at https://<user>.github.io/<repo>/ (any sub-path) on GitHub Pages.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    target: 'es2020',
  },
});
