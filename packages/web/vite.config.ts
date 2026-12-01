import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [svelte()],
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
      '/ws': { target: 'ws://localhost:7070', ws: true },
    },
  },
});
