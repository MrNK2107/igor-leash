import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Relative base: the site works under any sub-path (Cloudflare Pages root, GitHub Pages /repo/igor/).
// scripts/build-site.mjs copies dist into dist/site/igor/.
// three, @react-three/fiber and drei are pulled in only by the lazily imported scene module,
// so Vite puts them in their own chunk and the page shell loads first.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // The 3D chunk (three.js) is large by nature; everything else is small.
    chunkSizeWarningLimit: 1400,
  },
});
