import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The site is served under /cloud-crypt/ (see scripts/build-site and the deploy spec).
export default defineConfig({
  base: '/cloud-crypt/',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
});
