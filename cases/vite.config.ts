// Gerador de cases: app React em arquivo único (fora do Design System desde 01/12/2026).
//   npm run build  →  dist/index.html
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: './',
  publicDir: false,
  // Nenhuma variável de ambiente entra no bundle.
  envDir: path.join(here, 'no-env'),
  plugins: [react(), viteSingleFile({ removeViteModuleLoader: true })],
  resolve: {
    alias: {
      '@gove/runtime': path.resolve(here, '../artifact-runtime/index.ts'),
      '@': path.resolve(here, 'src'),
    },
  },
  server: { fs: { allow: ['..'] } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 4000,
  },
});
