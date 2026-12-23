// Start at login on Linux, where Electron has no setting for it: a .desktop
// file in the XDG autostart folder, which GNOME, KDE, Xfce and others read.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, posix } from 'node:path';
import { hostEnv } from './flatpak';

export function autostartPath(env: NodeJS.ProcessEnv = hostEnv(), home: string = homedir()): string {
  const config = env.XDG_CONFIG_HOME && posix.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : posix.join(home, '.config');
  return posix.join(config, 'autostart', 'intendwtr.desktop');
}

/** One argument of an Exec line: quoted, then escaped once more as a desktop-file string. */
const execArg = (arg: string) => `"${arg.replace(/["`$\\]/g, '\\$&').replace(/\\/g, '\\\\').replace(/%/g, '%%')}"`;

export function autostartEntry(command: string[]): string {
  return ['[Desktop Entry]', 'Type=Application', 'Name=Intendwtr', 'Comment=Daily focus layer for Mindwtr', `Exec=${command.map(execArg).join(' ')}`, 'Terminal=false', ''].join('\n');
}

/** Desktops switch an entry off by marking it, not always by deleting it. */
export function entryIsOn(text: string): boolean {
  return !/^\s*(Hidden\s*=\s*true|X-GNOME-Autostart-enabled\s*=\s*false)\s*$/im.test(text);
}

export function autostartOn(path: string = autostartPath()): boolean {
  try {
    return entryIsOn(readFileSync(path, 'utf8'));
  } catch {
    return false;
  }
}

export function setAutostart(on: boolean, command: string[], path: string = autostartPath()): void {
  if (!on) {
    rmSync(path, { force: true });
    return;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, autostartEntry(command));
}

/** A new version is a new AppImage file: point an entry that is on at the one running now. */
export function refreshAutostart(command: string[], path: string = autostartPath()): void {
  if (existsSync(path) && autostartOn(path)) setAutostart(true, command, path);
}
