// `npm run dev`: Vite dev server for the page + Electron pointed at it.
// Quitting the app (or Ctrl+C) stops both. Port 1421, so it can run next to
// `npm run dev:web` (1420).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { buildElectron } from './build.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const require = createRequire(import.meta.url);

await buildElectron({ mode: 'development' });
const server = await createServer({ configFile: resolve(root, 'vite.config.ts'), server: { port: 1421, strictPort: true } });
await server.listen();
const url = server.resolvedUrls?.local[0] ?? 'http://localhost:1421/';
console.log(`page at ${url}`);

const child = spawn(require('electron'), [root, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url },
});
const stop = async (code = 0) => {
  await server.close();
  process.exit(code);
};
child.on('exit', (code) => void stop(code ?? 0));
process.on('SIGINT', () => child.kill());
process.on('SIGTERM', () => child.kill());
