import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** Workspace packages resolve to their TypeScript sources, so no prior build is needed. */
export const workspaceAliases = {
  '@hexmap/core': path.resolve(__dirname, '../core/src/index.ts'),
  '@hexmap/canvas': path.resolve(__dirname, '../canvas/src/index.ts'),
  '@hexmap/renderer': path.resolve(__dirname, '../renderer/src/index.ts'),
};

export default defineConfig({
  plugins: [react()],
  root: '.',
  resolve: { alias: workspaceAliases },
  // The sample maps are imported from the monorepo's maps/ folder.
  server: { fs: { allow: ['..'] } },
  build: {
    rollupOptions: {
      output: {
        // Libraries change less often than the app, so they cache better apart.
        manualChunks(id) {
          if (
            /node_modules\/(@codemirror|@lezer|codemirror|crelt|style-mod|w3c-keyname)/.test(id)
          ) {
            return 'codemirror';
          }
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          if (/\/(core|canvas|renderer)\/src\/|node_modules\/yaml\//.test(id)) return 'hexmap';
          if (/\/maps\/definitions\//.test(id)) return 'sample-maps';
          return undefined;
        },
      },
    },
  },
});
