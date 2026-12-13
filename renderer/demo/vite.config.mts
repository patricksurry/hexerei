import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const here = fileURLToPath(new URL('.', import.meta.url));
const repository = resolve(here, '../..');

// Builds from source, so that changes to any package show up immediately.
export default defineConfig({
  root: here,
  base: './',
  publicDir: false,
  resolve: {
    alias: {
      '@hexmap/core': resolve(repository, 'core/src/index.ts'),
      '@hexmap/canvas': resolve(repository, 'canvas/src/index.ts'),
      '@hexmap/renderer': resolve(repository, 'renderer/src/index.ts'),
    },
  },
  server: {
    // The maps live outside of the demo's root.
    fs: { allow: [repository] },
  },
});
