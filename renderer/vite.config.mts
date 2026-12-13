import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  build: {
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      name: 'HexmapRenderer',
      fileName: 'hexmap-renderer',
      formats: ['es', 'umd'],
    },
    rollupOptions: {
      external: ['@hexmap/core', '@hexmap/canvas'],
      output: {
        globals: {
          '@hexmap/core': 'HexmapCore',
          '@hexmap/canvas': 'HexmapCanvas',
        },
      },
    },
  },
});
