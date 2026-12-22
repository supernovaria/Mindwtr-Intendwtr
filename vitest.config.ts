import { defineConfig } from 'vitest/config';
// The first import of the whole store takes long on a slow machine, so tests get 30 s.
export default defineConfig({ test: { include: ['src/**/*.test.ts', 'electron/**/*.test.ts'], environment: 'node', testTimeout: 30_000 } });
