// Electron main process: the triage window, the always-on-top focus strip, and
// the IPC surface behind `window.intendwtr` (bridge.ts). The Mindwtr token
// stays here; the page only sees API responses.
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, screen, shell, Tray } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { IPC, type AppSettings, type RawRequest, type WindowName } from './bridge';
import { GoogleCalendar } from './gcal';
import * as mindwtr from './mindwtr';

const devUrl = process.env.VITE_DEV_SERVER_URL;
const windows: Partial<Record<WindowName, BrowserWindow>> = {};
let quitting = false;
let tray: Tray | null = null;
let toldAboutTray = false;

// Settings the main process needs before any window loads (the page keeps the rest).
const DEFAULT_HOTKEY = 'Control+Alt+Space';
const settingsPath = () => join(app.getPath('userData'), 'app-settings.json');
function readMainSettings(): { quickAddHotkey: string } {
  try {
    const raw = JSON.parse(readFileSync(settingsPath(), 'utf8')) as { quickAddHotkey?: unknown };
    return { quickAddHotkey: typeof raw.quickAddHotkey === 'string' ? raw.quickAddHotkey : DEFAULT_HOTKEY };
  } catch {
    return { quickAddHotkey: DEFAULT_HOTKEY };
  }
}
/**
 * Start with Windows. Run from source (no installer: Smart App Control blocks
 * unsigned installers), the login item starts this electron.exe with the app
 * folder, which loads the last build (`npm run build`).
 */
const loginItem = () => (app.isPackaged || devUrl ? {} : { path: process.execPath, args: [app.getAppPath()] });
function openAtLogin(): boolean {
  return !devUrl && app.getLoginItemSettings(loginItem()).openAtLogin;
}
function setOpenAtLogin(on: boolean) {
  if (!devUrl) app.setLoginItemSettings({ openAtLogin: on, ...loginItem() });
}
function appSettings(): AppSettings {
  return {
    quickAddHotkey: readMainSettings().quickAddHotkey,
    openAtLogin: openAtLogin(),
    canOpenAtLogin: !devUrl,
  };
}
function registerHotkey(accelerator: string): void {
  globalShortcut.unregisterAll();
  if (!accelerator) return;
  let ok = false;
  try {
    ok = globalShortcut.register(accelerator, openQuickAdd);
  } catch {
    ok = false;
  }
  if (!ok) throw new Error(`Couldn't use ${accelerator}: it's not a valid shortcut, or another app already uses it.`);
}
/** Global shortcut / tray: show the strip with quick add open. */
function openQuickAdd() {
  switchTo('strip');
  windows.strip?.webContents.send(IPC.quickAdd);
}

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
    minHeight: 60, // the page sets the exact height to fit its content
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
    // Closing a window hides it; the app keeps running in the tray (Quit is in the tray menu).
    win.on('close', (event) => {
      if (quitting) return;
      event.preventDefault();
      win.hide();
      if (!toldAboutTray && tray && process.platform === 'win32') {
        toldAboutTray = true;
        tray.displayBalloon({ title: 'Intendwtr is still running', content: 'Find it in the tray. Quit from its menu there.', iconType: 'info' });
      }
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
  }
  triage.once('ready-to-show', () => triage.show());
}

/** The strip is exactly as tall as its content (up to the screen); only its width is the user's. */
function fitStripHeight(win: BrowserWindow, contentHeight: number) {
  const bounds = win.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const height = Math.max(60, Math.min(Math.ceil(contentHeight), area.height - 16));
  win.setMinimumSize(260, height);
  win.setMaximumSize(10_000, height);
  if (bounds.height !== height) {
    // Keep it on screen when it grows near the bottom edge.
    const y = Math.min(bounds.y, area.y + area.height - height);
    win.setBounds({ x: bounds.x, y: Math.max(area.y, y), width: bounds.width, height });
  }
}

function createTray() {
  const icon = nativeImage.createFromPath(join(__dirname, '..', '..', devUrl ? 'src/public' : 'dist', 'icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('Intendwtr');
  const menu = () =>
    Menu.buildFromTemplate([
      { label: 'Focus strip', click: () => switchTo('strip') },
      { label: 'Plan today (triage)', click: () => switchTo('triage') },
      { label: 'Quick add…', accelerator: readMainSettings().quickAddHotkey || undefined, click: openQuickAdd },
      { type: 'separator' },
      ...(devUrl ? [] : [{ label: 'Start with Windows', type: 'checkbox' as const, checked: openAtLogin(), click: (item: Electron.MenuItem) => setOpenAtLogin(item.checked) }]),
      { label: 'Quit Intendwtr', click: () => { quitting = true; app.quit(); } },
    ]);
  tray.on('click', () => {
    const visible = Object.values(windows).find((w) => w?.isVisible() && !w.isMinimized());
    if (visible) visible.focus();
    else switchTo('triage');
  });
  tray.on('right-click', () => tray?.popUpContextMenu(menu()));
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
  ipcMain.on(IPC.fitHeight, (event, height: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win !== windows.strip || typeof height !== 'number' || !Number.isFinite(height)) return;
    fitStripHeight(win, height);
  });
  ipcMain.handle(IPC.appSettings, () => appSettings());
  ipcMain.handle(IPC.setOpenAtLogin, (_e, on: unknown) => {
    setOpenAtLogin(on === true);
    return appSettings();
  });
  ipcMain.handle(IPC.setQuickAddHotkey, (_e, accelerator: unknown) => {
    const next = typeof accelerator === 'string' ? accelerator.trim() : '';
    try {
      registerHotkey(next);
    } catch (error) {
      registerHotkey(readMainSettings().quickAddHotkey); // keep the old one working
      throw error;
    }
    writeFileSync(settingsPath(), JSON.stringify({ quickAddHotkey: next }));
    return appSettings();
  });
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
    createTray();
    try {
      registerHotkey(readMainSettings().quickAddHotkey);
    } catch {
      // taken by another app: Settings shows it and lets Emily pick another
    }
  });
  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  // Windows only hide on close, so this only happens on quit.
  app.on('window-all-closed', () => app.quit());
}
