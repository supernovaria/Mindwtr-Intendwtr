// Electron main process: the triage window, the always-on-top focus strip, and
// the IPC surface behind `window.intendwtr` (bridge.ts). The Mindwtr token
// stays here; the page only sees API responses.
import { app, BrowserWindow, dialog, ipcMain, screen, shell } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { IPC, type RawRequest, type WindowName } from './bridge';
import { GoogleCalendar } from './gcal';
import * as mindwtr from './mindwtr';

const devUrl = process.env.VITE_DEV_SERVER_URL;
const windows: Partial<Record<WindowName, BrowserWindow>> = {};
let quitting = false;

// Separate profile for tests, so a test run doesn't touch the real pick.
if (process.env.INTENDWTR_USER_DATA) app.setPath('userData', process.env.INTENDWTR_USER_DATA);

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}
const statePath = () => join(app.getPath('userData'), 'window-state.json');
function loadState(): Partial<Record<WindowName, Bounds>> {
  try {
    return JSON.parse(readFileSync(statePath(), 'utf8'));
  } catch {
    return {};
  }
}
function saveBounds(name: WindowName, win: BrowserWindow) {
  if (win.isMaximized() || win.isMinimized()) return;
  const state = loadState();
  state[name] = win.getBounds();
  try {
    writeFileSync(statePath(), JSON.stringify(state));
  } catch {
    // not fatal
  }
}
/** Saved bounds, if they still fit on a connected display. */
function visibleBounds(b: Bounds | undefined): Bounds | undefined {
  if (!b) return undefined;
  const fits = screen.getAllDisplays().some(({ workArea: w }) => b.x >= w.x - 20 && b.y >= w.y - 20 && b.x + 60 <= w.x + w.width && b.y + 40 <= w.y + w.height);
  return fits ? b : undefined;
}

function load(win: BrowserWindow, name: WindowName) {
  if (devUrl) void win.loadURL(`${devUrl}?window=${name}`);
  else void win.loadFile(join(__dirname, '..', '..', 'dist', 'index.html'), { query: { window: name } });
}

const webPreferences = () => ({
  preload: join(__dirname, '..', 'preload', 'index.cjs'),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
});

function createWindows() {
  const state = loadState();
  const triage = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 900,
    minHeight: 560,
    ...visibleBounds(state.triage),
    title: 'Intendwtr',
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#f8fafc',
    webPreferences: webPreferences(),
  });
  const work = screen.getPrimaryDisplay().workArea;
  const strip = new BrowserWindow({
    width: 340,
    height: 560,
    x: work.x + work.width - 360,
    y: work.y + 80,
    ...visibleBounds(state.strip),
    minWidth: 260,
    minHeight: 220,
    title: 'Intendwtr focus',
    frame: false,
    // Opaque on purpose: transparent frameless windows on Windows can stop
    // painting after minimize/restore and turn invisible.
    backgroundColor: '#ffffff',
    alwaysOnTop: true,
    show: false,
    resizable: true,
    webPreferences: webPreferences(),
  });
  strip.setAlwaysOnTop(true, 'floating');
  // Double-clicking the top bar (a drag region) asks Windows to maximize the
  // strip; turn that into minimize. The strip has no other way to maximize.
  strip.on('maximize', () => {
    strip.unmaximize();
    strip.minimize();
  });
  windows.triage = triage;
  windows.strip = strip;
  for (const [name, win] of Object.entries(windows) as [WindowName, BrowserWindow][]) {
    load(win, name);
    win.on('moved', () => saveBounds(name, win));
    win.on('resized', () => saveBounds(name, win));
    // Closing either window quits: a hidden other window would otherwise keep the app alive.
    win.on('close', () => {
      if (!quitting) {
        quitting = true;
        app.quit();
      }
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
  }
  triage.once('ready-to-show', () => triage.show());
}

function switchTo(to: WindowName) {
  const target = windows[to];
  const other = windows[to === 'strip' ? 'triage' : 'strip'];
  if (!target) return;
  target.show();
  if (target.isMinimized()) target.restore();
  target.focus();
  other?.hide();
}

function registerIpc(gcal: GoogleCalendar) {
  ipcMain.handle(IPC.request, (_e, req: RawRequest) => mindwtr.request(req));
  ipcMain.handle(IPC.connection, () => mindwtr.connectionInfo());
  ipcMain.handle(IPC.focusLimit, () => mindwtr.focusLimit());
  ipcMain.handle(IPC.snapshot, () => mindwtr.snapshot());
  ipcMain.handle(IPC.switchTo, (_e, to: WindowName) => switchTo(to === 'strip' ? 'strip' : 'triage'));
  ipcMain.handle(IPC.gcalStatus, () => gcal.status());
  ipcMain.handle(IPC.gcalSignIn, () => gcal.signIn());
  ipcMain.handle(IPC.gcalSignOut, () => gcal.signOut());
  ipcMain.handle(IPC.gcalImportCredentials, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      title: 'Choose the Google OAuth client file',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    };
    const picked = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    if (picked.canceled || !picked.filePaths[0]) return null;
    return gcal.importCredentials(picked.filePaths[0]);
  });
  ipcMain.handle(IPC.gcalCalendars, () => gcal.calendars());
  ipcMain.handle(IPC.gcalEvents, (_e, ids: string[], from: string, to: string) => gcal.events(ids, from, to));
  ipcMain.handle(IPC.gcalUpdate, (_e, calendarId: string, eventId: string, change: { title?: string; start?: string; end?: string }) =>
    gcal.update(calendarId, eventId, change),
  );
  ipcMain.handle(IPC.gcalSplit, (_e, calendarId: string, eventId: string, at: string) => gcal.split(calendarId, eventId, at));
  ipcMain.handle(IPC.gcalSetTaskList, (_e, calendarId: string, eventId: string, lines: unknown) =>
    gcal.setTaskList(String(calendarId), String(eventId), Array.isArray(lines) ? lines.map(String) : []),
  );
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const visible = Object.values(windows).find((w) => w?.isVisible());
    if (visible) {
      if (visible.isMinimized()) visible.restore();
      visible.focus();
    } else switchTo('triage');
  });
  app.whenReady().then(() => {
    app.setAppUserModelId('com.supernovaria.intendwtr');
    registerIpc(new GoogleCalendar(app.getPath('userData'), (url) => shell.openExternal(url)));
    createWindows();
  });
  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('window-all-closed', () => app.quit());
}
