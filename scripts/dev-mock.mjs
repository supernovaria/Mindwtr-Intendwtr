// `npm run dev:mock`: the desktop app against the mock Local API (port 3457),
// with its own profile, so neither real data nor the real pick is touched.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const env = {
  ...process.env,
  INTENDWTR_API_PORT: '3457',
  INTENDWTR_API_TOKEN: 'dev-token',
  INTENDWTR_FOCUS_LIMIT: '5',
  INTENDWTR_USER_DATA: resolve(root, '.dev-profile'),
};
const mock = spawn(process.execPath, [resolve(root, 'scripts/mock-local-api.mjs'), '--port', '3457'], { stdio: 'inherit', env });
const app = spawn(process.execPath, [resolve(root, 'scripts/dev.mjs')], { stdio: 'inherit', env });
app.on('exit', (code) => {
  mock.kill();
  process.exit(code ?? 0);
});
process.on('SIGINT', () => app.kill());
