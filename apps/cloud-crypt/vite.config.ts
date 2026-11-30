import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Relative base: the site works under any sub-path (Cloudflare Pages root, GitHub Pages /repo/cloud-crypt/).
// scripts/build-site.mjs copies dist into dist/site/cloud-crypt/.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
});
