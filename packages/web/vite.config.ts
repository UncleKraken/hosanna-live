import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

const version = JSON.parse(readFileSync(r('../../package.json'), 'utf8')).version as string;

export default defineConfig({
  plugins: [svelte()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  resolve: {
    alias: {
      '@hosanna/core': r('../core/src/index.ts'),
      '@hosanna/i18n': r('../i18n/src/index.ts'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Older church tablets (iOS 15, Android 9 Chrome) must still work.
    target: ['es2020', 'safari15', 'chrome90'],
    rollupOptions: {
      input: {
        index: r('index.html'),
        output: r('output.html'),
        stage: r('stage.html'),
      },
    },
  },
  server: {
    proxy: {
      '/api': 'http://localhost:7070',
      '/media': 'http://localhost:7070',
      '/ws': { target: 'ws://localhost:7070', ws: true },
    },
  },
});
