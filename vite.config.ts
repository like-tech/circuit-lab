import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // GitHub Pages project site: https://<user>.github.io/circuit-lab/
  // Change this (and the matching BASE in scripts/build-sw.mjs) if the
  // repository name or custom-domain root differs.
  base: '/circuit-lab/',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
  worker: {
    format: 'es',
  },
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        lab: 'lab.html',
        schematic: 'schematic.html',
      },
    },
  },
});
