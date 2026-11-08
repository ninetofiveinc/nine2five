import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Two pages ship: the office at /, and the page that sells it at /landing/. compare.html and
// render.html are left out on purpose - they are tools for building the cast, not part of the site.
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        app: resolve(import.meta.dirname, 'index.html'),
        landing: resolve(import.meta.dirname, 'landing/index.html'),
      },
    },
    // The floor is tens of megabytes of models; warning about every chunk over 500 kB is noise here.
    chunkSizeWarningLimit: 4000,
  },
});
