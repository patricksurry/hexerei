import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@hexmap/core': resolve(__dirname, '../core/src/index.ts'),
      '@hexmap/canvas': resolve(__dirname, '../canvas/src/index.ts'),
      '@hexmap/renderer': resolve(__dirname, 'src/index.ts'),
    },
  },
  test: {
    environment: 'node',
  },
});
