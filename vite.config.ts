// Frontend build for Tauri, and `npm run dev:web`: the same UI in a browser tab.
// In the browser there is no Rust side, so /mindwtr/* is proxied to a Local API
// (the mock by default) with the bearer token added here, never in the page.
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const apiPort = process.env.INTENDWTR_API_PORT ?? '3457';
const apiToken = process.env.INTENDWTR_API_TOKEN ?? 'dev-token';

export default defineConfig({
  root: resolve(import.meta.dirname, 'src'),
  base: './',
  clearScreen: false,
  oxc: { jsx: { runtime: 'automatic' } },
  server: {
    port: 1420,
    strictPort: true,
    fs: { allow: [import.meta.dirname] },
    proxy: {
      '/mindwtr': {
        target: `http://127.0.0.1:${apiPort}`,
        rewrite: (path) => path.replace(/^\/mindwtr/, ''),
        headers: { Authorization: `Bearer ${apiToken}` },
      },
    },
  },
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    target: 'chrome120',
    chunkSizeWarningLimit: 4000,
  },
});
