// Starts a built or packaged Intendwtr against the mock Local API and checks
// that it works: tasks show, a day can be started, the strip opens and stays on
// top, closing hides, opening again brings it back. Saves screenshots.
//
//   node scripts/smoke.mjs --out <dir> -- <program> [args…]
//
// Meant for CI, on a machine that isn't anyone's: on Windows the app writes its
// login item and Start menu entry even with a temporary profile. On macOS and
// Linux it runs with a temporary home folder that holds a Mindwtr config, so
// finding port, token and data.json there is tested too. Needs Node 22+.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const split = process.argv.indexOf('--');
const outAt = process.argv.indexOf('--out');
const [program, ...programArgs] = split > 0 ? process.argv.slice(split + 1) : [];
if (!program || outAt < 0) {
  console.error('usage: node scripts/smoke.mjs --out <dir> -- <program> [args…]');
  process.exit(2);
}
const out = resolve(process.argv[outAt + 1]);
mkdirSync(out, { recursive: true });
const isMac = process.platform === 'darwin';
const isLinux = process.platform === 'linux';
const API_PORT = '3467';
const DEBUG_PORT = '9467';
const TOKEN = 'smoke-token';
const FOCUS_LIMIT = 4;

const log = (line) => {
  console.log(line);
  appendFileSync(join(out, 'smoke.log'), `${line}\n`);
};
let failed = 0;
const check = (what, ok, detail = '') => {
  log(`${ok ? 'ok    ' : 'FAILED'} ${what}${detail === '' ? '' : `  [${detail}]`}`);
  if (!ok) failed++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, probe, timeout = 20_000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      last = await probe();
      if (last) return last;
    } catch (error) {
      last = error;
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${what} (last: ${String(last)})`);
}
/** Output of a command, or null if it isn't there or fails. */
const tryRun = (cmd, args) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000 });
  } catch (error) {
    log(`note   ${cmd}: ${String(error.message).split('\n')[0]}`);
    return null;
  }
};

// ---- A home of its own, with Mindwtr's files where this system keeps them ----
// (A Flatpak has a /tmp of its own, and keeps its profile in the home folder.)
const isFlatpak = program === 'flatpak';
const temp = mkdtempSync(join(isFlatpak ? homedir() : tmpdir(), 'intendwtr-smoke-'));
const env = { ...process.env, INTENDWTR_USER_DATA: join(temp, 'profile') };
mkdirSync(env.INTENDWTR_USER_DATA, { recursive: true });
if (isFlatpak) delete env.INTENDWTR_USER_DATA;
if (isMac || isLinux) {
  env.HOME = temp;
  delete env.XDG_CONFIG_HOME;
  delete env.XDG_DATA_HOME;
  const support = join(temp, 'Library', 'Application Support', 'mindwtr');
  const config = isMac ? join(support, 'config') : join(temp, '.config', 'mindwtr');
  const data = isMac ? join(support, 'data') : join(temp, '.local', 'share', 'mindwtr');
  mkdirSync(config, { recursive: true });
  mkdirSync(data, { recursive: true });
  writeFileSync(join(config, 'config.toml'), `local_api_enabled = "true"\nlocal_api_port = "${API_PORT}"\n`);
  writeFileSync(join(config, 'secrets.toml'), `local_api_token = "${TOKEN}"\n`);
  writeFileSync(join(data, 'data.json'), JSON.stringify({ tasks: [], projects: [], areas: [], settings: { gtd: { focusTaskLimit: FOCUS_LIMIT } } }));
} else {
  Object.assign(env, { INTENDWTR_API_PORT: API_PORT, INTENDWTR_API_TOKEN: TOKEN, INTENDWTR_FOCUS_LIMIT: String(FOCUS_LIMIT) });
}

// ---- The app's pages, over the DevTools protocol ----
async function connect(name) {
  const target = await until(`the ${name} window`, async () => {
    const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
    return list.find((t) => t.type === 'page' && t.url.includes(`window=${name}`));
  }, 60_000);
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => {
    socket.onopen = ok;
    socket.onerror = fail;
  });
  let id = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) waiting.get(message.id)?.(message);
  };
  const send = (method, params = {}) =>
    new Promise((ok, fail) => {
      const mine = ++id;
      const timer = setTimeout(() => fail(new Error(`${name}: no answer to ${method}`)), 15_000);
      waiting.set(mine, (m) => {
        clearTimeout(timer);
        if (m.error) fail(new Error(`${method}: ${m.error.message}`));
        else ok(m.result);
      });
      socket.send(JSON.stringify({ id: mine, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`${name}: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value;
  };
  return {
    evaluate,
    shows: (text) => evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`),
    visible: () => evaluate(`document.visibilityState === 'visible'`),
    async screenshot(file) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(out, file), Buffer.from(data, 'base64'));
    },
  };
}

/** The whole screen, so window placement and "on top" can be looked at. */
function screenshotDesktop(file) {
  if (isMac) tryRun('screencapture', ['-x', join(out, file)]);
  else if (isLinux && !process.env.WAYLAND_DISPLAY) tryRun('import', ['-window', 'root', join(out, file)]);
}

const mock = spawn(process.execPath, [fileURLToPath(new URL('mock-local-api.mjs', import.meta.url)), '--port', API_PORT, '--token', TOKEN, '--focus-limit', String(FOCUS_LIMIT)], { stdio: 'inherit' });
const flags = [`--remote-debugging-port=${DEBUG_PORT}`];
const start = () => {
  const child = spawn(program, [...programArgs, ...flags], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: !isMac });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => appendFileSync(join(out, 'app.log'), chunk));
  child.on('error', (error) => log(`FAILED to start: ${error.message}`));
  child.on('exit', (code, signal) => log(`note   process ${child.pid} ended (${signal ?? code})`));
  return child;
};
const running = () => fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`).then(() => true, () => false);
const app = start();
let onTop; // Linux: the strip's X11 window id

try {
  const triage = await connect('triage');
  const strip = await connect('strip');
  await until('tasks in triage', () => triage.shows('Send venue contract back'));
  check('triage shows Mindwtr tasks', true);
  await until('triage to be visible', triage.visible);
  check('triage window is visible', true);
  check("the focus limit is found (Mindwtr's data folder)", (await triage.evaluate('intendwtr.focusLimit()')) === FOCUS_LIMIT);
  check('the platform reaches the page', (await triage.evaluate('intendwtr.platform')) === process.platform);

  // Settings: words and choices for this system.
  await triage.evaluate(`document.querySelector('.settings-toggle').click()`);
  const label = isMac ? 'Open at login' : isLinux ? 'Start when you log in' : 'Start with Windows';
  await until('the login setting', () => triage.shows(label));
  check('login setting is worded for this system', true, label);
  const onWindows = !isMac && !isLinux;
  check(`the taskbar view is ${onWindows ? 'offered' : 'hidden'}`, (await triage.shows('Bar on the taskbar')) === onWindows);
  await triage.screenshot('1-settings.png');
  await triage.evaluate(`document.querySelector('.settings-toggle').click()`);

  // Pick a task and start the day: saves to Mindwtr and opens the strip.
  await triage.evaluate(`[...document.querySelectorAll('.candidate-body')].find((e) => e.innerText.includes('Send venue contract back')).click()`);
  await until('the picked task', () => triage.evaluate(`document.querySelector('.pick-column').innerText.includes('Send venue contract back')`));
  await triage.screenshot('2-triage.png');
  screenshotDesktop('2-desktop-triage.png');
  await triage.evaluate(`[...document.querySelectorAll('button')].find((b) => b.innerText === 'Start my day').click()`);
  await until('the strip to open', strip.visible);
  await until('the task in the strip', () => strip.shows('Send venue contract back'));
  check('Start my day opens the strip with the task', true);
  await sleep(1000);
  check('triage is hidden meanwhile', !(await triage.visible()));
  await strip.screenshot('3-strip.png');
  screenshotDesktop('3-desktop-strip.png');
  const size = JSON.parse(await strip.evaluate(`JSON.stringify([innerWidth, innerHeight, document.querySelector('.strip').scrollHeight])`));
  check('the strip is as tall as its content', Math.abs(size[1] - size[2]) <= 4, `${size[0]}x${size[1]}, content ${size[2]}`);

  if (isLinux) {
    // Asked of the X server, so this also shows the app runs on X11 / XWayland.
    const ids = (tryRun('xprop', ['-root', '_NET_CLIENT_LIST_STACKING']) ?? '').match(/0x[0-9a-f]+/g) ?? [];
    const windows = ids.map((id) => ({ id, props: (tryRun('xprop', ['-id', id, '_NET_WM_STATE', 'WM_CLASS']) ?? '').replace(/\s+/g, ' ').trim() })).filter((w) => w.props.includes('intendwtr'));
    onTop = windows.find((w) => w.props.includes('_NET_WM_STATE_ABOVE'))?.id;
    check('the strip is kept on top', Boolean(onTop), windows.map((w) => w.props).join(' | '));
  }

  // Start at login, switched on and off again.
  const login = await strip.evaluate(`intendwtr.app.setOpenAtLogin(true)`);
  log(`note   open at login after switching on: ${JSON.stringify(login)}`);
  if (isLinux) {
    const entry = join(temp, '.config', 'autostart', 'intendwtr.desktop');
    check('start at login writes an autostart entry', login.openAtLogin && existsSync(entry), existsSync(entry) ? readFileSync(entry, 'utf8').match(/^Exec=.*/m)?.[0] : 'no file');
  }
  const off = await strip.evaluate(`intendwtr.app.setOpenAtLogin(false)`);
  check('and it can be switched off', off.openAtLogin === false);

  // Closing hides; the app keeps running; opening it again brings the window back.
  // Closed from outside, as a person would: window.close() in the page takes another path.
  if (isLinux) tryRun('wmctrl', ['-i', '-c', onTop]);
  else if (isMac) tryRun('osascript', ['-e', 'tell application "System Events" to keystroke "w" using command down']);
  else tryRun('taskkill', ['/pid', String(app.pid)]);
  await until('the strip to hide', async () => !(await strip.visible()));
  await sleep(1500);
  check('closing hides the window, the app keeps running', await running());
  if (isMac) tryRun('open', ['-a', resolve(program, '..', '..', '..')]);
  else start();
  await until('the window to come back', strip.visible);
  check('opening it again brings the window back', true);

  if (isLinux && !process.env.WAYLAND_DISPLAY) {
    await strip.evaluate(`intendwtr.switchTo('triage')`);
    await until('triage again', triage.visible);
    await sleep(1000);
    tryRun('xdotool', ['key', 'ctrl+q']);
    await until('the app to quit', async () => !(await running()));
    check('Ctrl+Q really quits', true);
  }
  if (isMac) {
    tryRun('osascript', ['-e', `tell application "${resolve(program, '..', '..', '..')}" to quit`]);
    await until('the app to quit', async () => !(await running()));
    check('Quit really quits', true);
  }
} catch (error) {
  check(String(error.message ?? error), false);
  screenshotDesktop('failed-desktop.png');
} finally {
  mock.kill();
  // Only what this script started: everything with its debugging port on the command line.
  if (isMac || isLinux) tryRun('pkill', ['-f', `remote-debugging-port=${DEBUG_PORT}`]);
  else tryRun('taskkill', ['/pid', String(app.pid), '/t', '/f']);
}
log(failed ? `${failed} failed` : `all good: ${[program, ...programArgs].join(' ')}`);
process.exit(failed ? 1 : 0);
