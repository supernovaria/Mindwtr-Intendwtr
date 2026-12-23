// Electron main process: the triage window, the always-on-top focus strip, and
// the IPC surface behind `window.intendwtr` (bridge.ts). The Mindwtr token
// stays here; the page only sees API responses.
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, Notification, safeStorage, screen, shell, Tray } from 'electron';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { autostartOn, refreshAutostart, setAutostart } from './autostart';
import { flatpakCommand } from './flatpak';
import { IPC, type AppSettings, type RawRequest, type StripMode, type StripPlacement, type WindowName } from './bridge';
import { CalendarLinks } from './calendarLinks';
import { GoogleCalendar, sealText } from './gcal';
import * as mindwtr from './mindwtr';

const devUrl = process.env.VITE_DEV_SERVER_URL;
const isWindows = process.platform === 'win32';
const isMac = process.platform === 'darwin';
const isLinux = process.platform === 'linux';
const windows: Partial<Record<WindowName, BrowserWindow>> = {};
let quitting = false;
let tray: Tray | null = null;
let toldAboutTray = false;
/** The window last shown, so a tray click brings back that one. */
let lastShown: WindowName = 'triage';

// Settings the main process needs before any window loads (the page keeps the rest).
interface MainSettings {
  /** The focus strip floats, or sits as a bar over the taskbar (Windows only). */
  stripMode: StripMode;
  /** Taskbar bar: distance from the screen's left edge, and its width. */
  taskbarLeft: number;
  taskbarWidth: number;
  /** Windows: Start with Windows was switched on once, on the first run; after that it's the user's. */
  loginItemSetUp: boolean;
}
const MAIN_DEFAULTS: MainSettings = { stripMode: 'floating', taskbarLeft: 900, taskbarWidth: 480, loginItemSetUp: false };
const settingsPath = () => join(app.getPath('userData'), 'app-settings.json');
function readMainSettings(): MainSettings {
  try {
    const raw = JSON.parse(readFileSync(settingsPath(), 'utf8')) as Partial<MainSettings>;
    return {
      stripMode: isWindows && raw.stripMode === 'taskbar' ? 'taskbar' : 'floating',
      taskbarLeft: typeof raw.taskbarLeft === 'number' ? raw.taskbarLeft : MAIN_DEFAULTS.taskbarLeft,
      taskbarWidth: typeof raw.taskbarWidth === 'number' ? raw.taskbarWidth : MAIN_DEFAULTS.taskbarWidth,
      loginItemSetUp: raw.loginItemSetUp === true,
    };
  } catch {
    return { ...MAIN_DEFAULTS };
  }
}
function writeMainSettings(change: Partial<MainSettings>) {
  try {
    writeFileSync(settingsPath(), JSON.stringify({ ...readMainSettings(), ...change }));
  } catch {
    // not fatal
  }
}
/**
 * Starting at login. On Linux this is a .desktop file (autostart.ts); on macOS
 * a login item, which can only be the app itself, so not a run from source.
 *
 * On Windows, run from source (no installer: Smart App Control blocks
 * unsigned installers), the login item starts this electron.exe with the app
 * folder, which loads the last build (`npm run build`).
 */
const loginItem = () => (app.isPackaged || devUrl ? {} : { path: process.execPath, args: [app.getAppPath()] });
const openAtLoginLabel = isWindows ? 'Start with Windows' : isMac ? 'Open at login' : 'Start when you log in';
/** What starts this app on Linux: Flatpak, the AppImage file (it runs from a temporary mount), or the program. */
const linuxCommand = () => flatpakCommand() ?? (process.env.APPIMAGE ? [process.env.APPIMAGE] : [process.execPath, ...(app.isPackaged ? [] : [app.getAppPath()])]);
function openAtLoginBlocked(): AppSettings['openAtLoginBlocked'] {
  if (isMac && !app.isPackaged) return { note: 'only in the installed app', hint: 'Not when run from source' };
  if (devUrl) return { note: 'not in a dev run', hint: 'Not in a dev run (npm run dev); use npm start' };
  // Opened from the disk image or Downloads, the login item would point at a place that goes away.
  if (isMac && !app.isInApplicationsFolder()) return { note: 'move the app to Applications first', hint: 'Drag Intendwtr into your Applications folder, then open it from there' };
  return null;
}
function openAtLogin(): boolean {
  if (openAtLoginBlocked()) return false;
  return isLinux ? autostartOn() : app.getLoginItemSettings(loginItem()).openAtLogin;
}
function setOpenAtLogin(on: boolean) {
  if (openAtLoginBlocked()) return;
  if (isLinux) {
    setAutostart(on, linuxCommand());
    tray?.setContextMenu(trayMenu()); // its tick
  } else app.setLoginItemSettings({ openAtLogin: on, ...loginItem() });
}
/**
 * Start with Windows is on by default (like Mindwtr QuickAdd): switch it on at
 * the first run. On macOS and Linux it stays off until it's switched on.
 */
function setUpLoginItem() {
  if (isLinux && !devUrl) refreshAutostart(linuxCommand());
  if (!isWindows || devUrl || readMainSettings().loginItemSetUp) return;
  setOpenAtLogin(true);
  writeMainSettings({ loginItemSetUp: true });
}

const publicFile = (name: string) => join(__dirname, '..', '..', devUrl ? 'src/public' : 'dist', name);
/** The app icon (on Windows an .ico, so it picks the right size for tray, taskbar and title bar). */
const iconPath = () => publicFile(isWindows ? 'icon.ico' : 'icon.png');
const APP_ID = 'com.supernovaria.intendwtr';

/**
 * The icon for the Start menu entry (and the taskbar button, which takes it
 * from there): a copy whose name follows its content. Windows caches shortcut
 * icons by path, so a new icon under the old name would keep showing the old one.
 */
function shortcutIconPath(): string {
  const source = iconPath();
  const bytes = readFileSync(source);
  const name = `icon-${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}.ico`;
  const dir = app.getPath('userData');
  const target = join(dir, name);
  if (!existsSync(target)) copyFileSync(source, target);
  for (const old of readdirSync(dir)) if (/^icon-[0-9a-f]{8}\.ico$/.test(old) && old !== name) rmSync(join(dir, old), { force: true });
  return target;
}

/**
 * A Start menu entry, so Intendwtr can be started again after Quit. Run from
 * source there is no installer to make one, so the app writes it itself on
 * each start (pointing at wherever it runs from now).
 */
function writeStartMenuShortcut() {
  if (devUrl || !isWindows) return;
  const link = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Intendwtr.lnk');
  const fromSource = !app.isPackaged;
  shell.writeShortcutLink(link, 'create', {
    target: process.execPath,
    args: fromSource ? `"${app.getAppPath()}"` : '',
    cwd: fromSource ? app.getAppPath() : undefined,
    description: 'Daily focus layer for Mindwtr',
    icon: shortcutIconPath(),
    iconIndex: 0,
    appUserModelId: APP_ID,
  });
}

function appSettings(): AppSettings {
  return {
    openAtLogin: openAtLogin(),
    openAtLoginLabel,
    openAtLoginBlocked: openAtLoginBlocked(),
  };
}

// ---- Taskbar bar: the strip sitting on the taskbar ----

let keepOnTopTimer: ReturnType<typeof setInterval> | undefined;

/** The screen with the taskbar, and how tall the taskbar is (bottom taskbar; 48 if it auto-hides). */
function taskbarGeometry() {
  const display = screen.getPrimaryDisplay();
  const height = display.bounds.y + display.bounds.height - (display.workArea.y + display.workArea.height);
  return { display, height: height > 0 ? height : 48 };
}

function placement(): StripPlacement {
  return { mode: readMainSettings().stripMode, taskbarHeight: taskbarGeometry().height };
}

/** Put the strip where its mode says: back at its floating spot, or on the taskbar. */
function applyStripMode(win: BrowserWindow) {
  const settings = readMainSettings();
  clearInterval(keepOnTopTimer);
  if (settings.stripMode === 'taskbar') {
    const { display, height } = taskbarGeometry();
    const bottom = display.bounds.y + display.bounds.height;
    const width = Math.min(settings.taskbarWidth, display.bounds.width);
    const x = display.bounds.x + Math.max(0, Math.min(settings.taskbarLeft, display.bounds.width - width));
    win.setMinimumSize(260, height);
    win.setMaximumSize(10_000, height);
    win.setBounds({ x, y: bottom - height, width, height });
    // Above the taskbar, which comes to the front whenever it's clicked.
    win.setAlwaysOnTop(true, 'screen-saver');
    keepOnTopTimer = setInterval(() => {
      if (win.isVisible() && !win.isMinimized()) win.moveTop();
    }, 1500);
  } else {
    win.setAlwaysOnTop(true, 'floating');
    const saved = visibleBounds(loadState().strip);
    if (saved) win.setBounds(saved);
  }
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
/** Triage's full size while it is shrunk to the calendar-only view (not saved meanwhile). */
let triageFull: { bounds: Bounds; maximized: boolean } | null = null;
const TRIAGE_MIN = { width: 900, height: 560 };
const CALENDAR_VIEW_WIDTH = 440;

function compactTriage(win: BrowserWindow, on: boolean) {
  if (on && !triageFull) {
    const maximized = win.isMaximized();
    if (maximized) win.unmaximize();
    const b = win.getBounds();
    triageFull = { bounds: b, maximized };
    win.setMinimumSize(340, 400);
    win.setBounds({ x: b.x + b.width - CALENDAR_VIEW_WIDTH, y: b.y, width: CALENDAR_VIEW_WIDTH, height: b.height });
  } else if (!on && triageFull) {
    const full = triageFull;
    triageFull = null;
    win.setMinimumSize(TRIAGE_MIN.width, TRIAGE_MIN.height);
    win.setBounds(full.bounds);
    if (full.maximized) win.maximize();
  }
}

function saveBounds(name: WindowName, win: BrowserWindow) {
  if (win.isMaximized() || win.isMinimized()) return;
  if (name === 'triage' && triageFull) return; // the calendar-only size isn't its real size
  if (name === 'strip' && readMainSettings().stripMode === 'taskbar') {
    // Dragged along the taskbar or made wider: remember that, and stay on the taskbar.
    const b = win.getBounds();
    const { display } = taskbarGeometry();
    writeMainSettings({ taskbarLeft: b.x - display.bounds.x, taskbarWidth: b.width });
    const bottom = display.bounds.y + display.bounds.height;
    if (b.y + b.height !== bottom) win.setBounds({ ...b, y: bottom - b.height });
    return;
  }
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
    minWidth: TRIAGE_MIN.width,
    minHeight: TRIAGE_MIN.height,
    ...visibleBounds(state.triage),
    title: 'Intendwtr',
    icon: iconPath(),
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
    icon: iconPath(),
    frame: false,
    // Opaque on purpose: transparent frameless windows on Windows can stop
    // painting after minimize/restore and turn invisible.
    backgroundColor: '#ffffff',
    alwaysOnTop: true,
    // A tool window: no taskbar button and not in Alt+Tab (it is always on top anyway).
    // The tray brings it back after it's hidden.
    skipTaskbar: true,
    ...(isWindows ? { type: 'toolbar' } : {}),
    // macOS: only a panel can float over another app's full-screen window.
    ...(isMac ? { type: 'panel', maximizable: false, fullscreenable: false } : {}),
    show: false,
    resizable: true,
    webPreferences: webPreferences(),
  });
  // Virtual desktops and Spaces: the strip comes along. A panel needs no change
  // of process type for that (which would hide the Dock icon for a moment).
  if (!isWindows) strip.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  applyStripMode(strip);
  // The taskbar button takes its icon from these window properties (else from a
  // cached copy of the Start menu entry's); the content-named copy keeps it fresh.
  // The relaunch command also makes "Pin to taskbar" start Intendwtr, not bare Electron.
  if (isWindows && !devUrl) {
    const details = {
      appId: APP_ID,
      appIconPath: shortcutIconPath(),
      appIconIndex: 0,
      relaunchCommand: app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${app.getAppPath()}"`,
      relaunchDisplayName: 'Intendwtr',
    };
    triage.setAppDetails(details);
  }
  // Double-clicking the top bar (a drag region) asks Windows to maximize the
  // strip; turn that into hide (a minimized tool window would have no taskbar
  // button to come back from). The strip has no other way to maximize.
  strip.on('maximize', () => {
    if (isMac) return; // not maximizable there
    strip.unmaximize();
    if (isWindows) strip.hide();
  });
  windows.triage = triage;
  windows.strip = strip;
  for (const [name, win] of Object.entries(windows) as [WindowName, BrowserWindow][]) {
    load(win, name);
    if (isLinux) {
      // No "finished moving" events here: save once it has been still for a moment.
      let timer: ReturnType<typeof setTimeout>;
      const save = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (!win.isDestroyed()) saveBounds(name, win);
        }, 500);
      };
      win.on('move', save);
      win.on('resize', save);
    } else {
      win.on('moved', () => saveBounds(name, win));
      win.on('resized', () => saveBounds(name, win));
    }
    // Closing a window hides it; the app keeps running in the tray (Quit is in the tray menu).
    win.on('close', (event) => {
      if (quitting) return;
      event.preventDefault();
      win.hide();
      if (toldAboutTray) return;
      if (isWindows && tray) {
        toldAboutTray = true;
        tray.displayBalloon({ title: 'Intendwtr is still running', content: 'Find it in the tray. Quit from its menu there.', iconType: 'info' });
      } else if (isLinux) {
        // Not every Linux desktop shows tray icons, so name the way back that always works.
        toldAboutTray = true;
        new Notification({ title: 'Intendwtr is still running', body: 'Open it again from your apps or its tray icon. To quit, press Ctrl+Q in its main window.' }).show();
      }
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^(https?:\/\/|mailto:)/i.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
  }
  triage.once('ready-to-show', () => triage.show());
}

/** Lock the window to one height. Raise the max before the min when growing, so min never exceeds max. */
function setHeightLimits(win: BrowserWindow, from: number, to: number) {
  if (to > from) {
    win.setMaximumSize(10_000, to);
    win.setMinimumSize(260, to);
  } else {
    win.setMinimumSize(260, to);
    win.setMaximumSize(10_000, to);
  }
}

/** The strip is exactly as tall as its content (up to the screen); only its width is the user's. */
function fitStripHeight(win: BrowserWindow, contentHeight: number) {
  const bounds = win.getBounds();
  if (readMainSettings().stripMode === 'taskbar') {
    // The bar stays on the taskbar and opens upward.
    const { display, height: barHeight } = taskbarGeometry();
    const bottom = display.bounds.y + display.bounds.height;
    const height = Math.max(barHeight, Math.min(Math.ceil(contentHeight), display.bounds.height - 16));
    setHeightLimits(win, bounds.height, height);
    if (bounds.height !== height || bounds.y + bounds.height !== bottom) win.setBounds({ x: bounds.x, y: bottom - height, width: bounds.width, height });
    return;
  }
  const area = screen.getDisplayMatching(bounds).workArea;
  const height = Math.max(60, Math.min(Math.ceil(contentHeight), area.height - 16));
  setHeightLimits(win, bounds.height, height);
  if (bounds.height !== height) {
    // Keep it on screen when it grows near the bottom edge.
    const y = Math.min(bounds.y, area.y + area.height - height);
    win.setBounds({ x: bounds.x, y: Math.max(area.y, y), width: bounds.width, height });
  }
}

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Focus strip', click: () => switchTo('strip') },
    { label: 'Plan today (triage)', click: () => switchTo('triage') },
    { type: 'separator' },
    ...(openAtLoginBlocked() ? [] : [{ label: openAtLoginLabel, type: 'checkbox' as const, checked: openAtLogin(), click: (item: Electron.MenuItem) => setOpenAtLogin(item.checked) }]),
    { label: 'Quit Intendwtr', click: () => { quitting = true; app.quit(); } },
  ]);
}

function createTray() {
  // macOS: a black shape with "Template" in its name, which the menu bar recolours.
  tray = new Tray(nativeImage.createFromPath(isMac ? publicFile('trayTemplate.png') : iconPath()));
  tray.setToolTip('Intendwtr');
  if (isMac) {
    // Menu bar icons open their menu on any click; the Dock icon brings the window back.
    tray.on('click', () => tray?.popUpContextMenu(trayMenu()));
  } else {
    tray.on('click', () => {
      const visible = Object.values(windows).find((w) => w?.isVisible() && !w.isMinimized());
      if (visible) visible.focus();
      else switchTo(lastShown);
    });
  }
  // Linux draws the menu itself, so it has to be handed over beforehand.
  if (isLinux) tray.setContextMenu(trayMenu());
  else tray.on('right-click', () => tray?.popUpContextMenu(trayMenu()));
}

/** macOS: the menu bar. Copy, paste and undo in text fields only work through its Edit menu. */
function createMacMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'fileMenu' },
      { role: 'editMenu' },
      ...(app.isPackaged ? [] : [{ role: 'viewMenu' as const }]),
      { role: 'windowMenu' },
    ]),
  );
}

/** Started again, or clicked in the Dock: show the window that was there last. */
function bringBack() {
  const visible = Object.values(windows).find((w) => w?.isVisible());
  if (visible) {
    if (visible.isMinimized()) visible.restore();
    visible.focus();
  } else switchTo(lastShown);
}

function switchTo(to: WindowName) {
  const target = windows[to];
  const other = windows[to === 'strip' ? 'triage' : 'strip'];
  if (!target) return;
  lastShown = to;
  target.show();
  if (target.isMinimized()) target.restore();
  target.focus();
  other?.hide();
}

/** A native right-click menu from the page's entries; resolves with the chosen id, or null. */
function showMenu(win: BrowserWindow | null, entries: unknown): Promise<string | null> {
  return new Promise((resolve) => {
    if (!win || !Array.isArray(entries)) return resolve(null);
    const template: Electron.MenuItemConstructorOptions[] = entries.slice(0, 30).map((raw: unknown) => {
      const entry = (raw ?? {}) as { type?: unknown; id?: unknown; label?: unknown; enabled?: unknown };
      if (entry.type === 'separator') return { type: 'separator' };
      return { label: String(entry.label ?? '').slice(0, 120), enabled: entry.enabled !== false, click: () => resolve(String(entry.id)) };
    });
    // The close callback can come before the click; give the click a moment to win.
    Menu.buildFromTemplate(template).popup({ window: win, callback: () => setTimeout(() => resolve(null), 100) });
  });
}

function registerIpc(gcal: GoogleCalendar, links: CalendarLinks) {
  ipcMain.handle(IPC.request, (_e, req: RawRequest) => mindwtr.request(req));
  ipcMain.handle(IPC.connection, () => mindwtr.connectionInfo());
  ipcMain.handle(IPC.focusLimit, () => mindwtr.focusLimit());
  ipcMain.handle(IPC.snapshot, () => mindwtr.snapshot());
  ipcMain.handle(IPC.switchTo, (_e, to: WindowName) => switchTo(to === 'strip' ? 'strip' : 'triage'));
  // Moving the strip by hand (see dragWindow in bridge.ts): follow the cursor
  // from where the drag started. On the taskbar it only slides sideways.
  let drag: { cursor: Electron.Point; win: Electron.Point } | null = null;
  ipcMain.on(IPC.dragWindow, (event, phase: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win !== windows.strip) return;
    const cursor = screen.getCursorScreenPoint();
    if (phase === 'start') {
      const [x, y] = win.getPosition();
      drag = { cursor, win: { x, y } };
    } else if (phase === 'move' && drag) {
      const x = drag.win.x + cursor.x - drag.cursor.x;
      const y = readMainSettings().stripMode === 'taskbar' ? drag.win.y : drag.win.y + cursor.y - drag.cursor.y;
      win.setPosition(Math.round(x), Math.round(y));
    } else if (phase === 'end' && drag) {
      drag = null;
      saveBounds('strip', win);
    }
  });
  ipcMain.on(IPC.compactTriage, (event, on: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && win === windows.triage) compactTriage(win, on === true);
  });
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
  ipcMain.handle(IPC.placeStrip, (_e, mode: unknown) => {
    const next: StripMode = isWindows && mode === 'taskbar' ? 'taskbar' : 'floating';
    if (next !== readMainSettings().stripMode) {
      writeMainSettings({ stripMode: next });
      if (windows.strip) applyStripMode(windows.strip);
    }
    return placement();
  });
  ipcMain.handle(IPC.showMenu, (event, entries: unknown) => showMenu(BrowserWindow.fromWebContents(event.sender), entries));
  ipcMain.handle(IPC.confirm, async (event, q: unknown) => {
    const { message, detail, ok, cancel } = (q ?? {}) as Record<string, unknown>;
    const str = (v: unknown, fallback: string) => (typeof v === 'string' && v ? v.slice(0, 500) : fallback);
    const options: Electron.MessageBoxOptions = {
      type: 'question',
      message: str(message, 'Are you sure?'),
      detail: typeof detail === 'string' ? detail.slice(0, 1000) : undefined,
      buttons: [str(ok, 'OK'), str(cancel, 'Cancel')],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    };
    const parent = BrowserWindow.fromWebContents(event.sender);
    const { response } = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
    return response === 0;
  });
  ipcMain.handle(IPC.openInMindwtr, async (_e, taskId: unknown) => {
    if (typeof taskId !== 'string' || !taskId || taskId.length > 200) return false;
    try {
      await shell.openExternal(`mindwtr://open?task=${encodeURIComponent(taskId)}`);
      return true;
    } catch {
      return false;
    }
  });
  ipcMain.handle(IPC.copyText, (_e, text: unknown) => {
    if (typeof text === 'string') clipboard.writeText(text.slice(0, 100_000));
  });
  ipcMain.handle(IPC.openLink, async (_e, url: unknown) => {
    if (typeof url !== 'string' || !/^(https?:|mailto:)/i.test(url) || url.length > 4000) return false;
    try {
      await shell.openExternal(url);
      return true;
    } catch {
      return false;
    }
  });
  ipcMain.handle(IPC.gcalStatus, () => gcal.status());
  ipcMain.handle(IPC.gcalSignIn, async () => {
    await gcal.signIn();
    try {
      await gcal.calendars();
    } catch (error) {
      gcal.signOut(); // signed in but no use, e.g. the Calendar API isn't enabled: what worked before stays
      throw error;
    }
    links.clear(); // the full connection takes their place
  });
  ipcMain.handle(IPC.linksList, () => links.list());
  ipcMain.handle(IPC.linksAdd, (_e, url: unknown) => links.add(typeof url === 'string' ? url.slice(0, 4000) : ''));
  ipcMain.handle(IPC.linksRemove, (_e, id: unknown) => links.remove(String(id)));
  ipcMain.handle(IPC.linksClear, () => links.clear());
  ipcMain.handle(IPC.linksEvents, (_e, from: unknown, to: unknown) => links.events(String(from), String(to)));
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

/**
 * Linux with Wayland: a Wayland app can't place its own windows or keep one on
 * top, which is all the focus strip is. Through XWayland it can, so start
 * again with that. It has to be on the command line: by the time this code
 * runs, Electron has already chosen. Passing --ozone-platform=… overrides this.
 */
function restartOnXwayland(): boolean {
  const wayland = process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY);
  if (!isLinux || !wayland || !process.env.DISPLAY || process.argv.some((a) => a.startsWith('--ozone-platform='))) return false;
  // Not app.relaunch: it doesn't start again this early, and an AppImage's files
  // are unmounted as it exits. Instead bash lets go of the open files it
  // inherits, waits until this process is gone, and starts the app again.
  const script = 'for f in /proc/$$/fd/*; do n=${f##*/}; [ "$n" -gt 2 ] && eval "exec $n>&-"; done; while kill -0 "$0" 2>/dev/null; do sleep 0.05; done; exec "$@"';
  const again = [process.env.APPIMAGE ?? process.execPath, ...process.argv.slice(1), '--ozone-platform=x11'];
  const child = spawn('bash', ['-c', script, String(process.pid), ...again], { detached: true, stdio: 'inherit' });
  child.on('error', () => undefined);
  if (child.pid === undefined) return false; // no bash: carry on as a Wayland window
  child.unref();
  return true;
}

if (restartOnXwayland()) {
  app.exit();
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', bringBack);
  if (isMac) app.on('activate', () => { if (windows.triage) bringBack(); });
  app.whenReady().then(() => {
    app.setAppUserModelId(APP_ID);
    setUpLoginItem();
    writeStartMenuShortcut();
    registerIpc(
      new GoogleCalendar(app.getPath('userData'), (url) => shell.openExternal(url)),
      new CalendarLinks(join(app.getPath('userData'), 'calendar-links.bin'), {
        seal: (text) => sealText(text, 'the calendar link'),
        open: (data) => safeStorage.decryptString(data),
      }),
    );
    if (isMac) createMacMenu();
    createWindows();
    createTray();
  });
  app.on('before-quit', () => {
    quitting = true;
  });
  // Windows only hide on close, so this only happens on quit.
  app.on('window-all-closed', () => app.quit());
}
