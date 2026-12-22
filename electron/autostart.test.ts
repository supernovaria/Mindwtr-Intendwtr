import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { autostartEntry, autostartOn, autostartPath, refreshAutostart, setAutostart } from './autostart';

describe('start at login on Linux', () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'intendwtr-'));
    file = join(dir, 'autostart', 'intendwtr.desktop');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('goes in the XDG autostart folder', () => {
    expect(autostartPath({}, '/home/a')).toBe('/home/a/.config/autostart/intendwtr.desktop');
    expect(autostartPath({ XDG_CONFIG_HOME: '/cfg' }, '/home/a')).toBe('/cfg/autostart/intendwtr.desktop');
  });

  it('quotes paths with spaces and special characters', () => {
    expect(autostartEntry(['/home/a/My Apps/Intendwtr.AppImage'])).toContain('\nExec="/home/a/My Apps/Intendwtr.AppImage"\n');
    expect(autostartEntry(['/a/$x%'])).toContain('\nExec="/a/\\\\$x%%"\n');
  });

  it('turns on and off', () => {
    expect(autostartOn(file)).toBe(false);
    setAutostart(true, ['/opt/Intendwtr/intendwtr'], file);
    expect(autostartOn(file)).toBe(true);
    setAutostart(false, [], file);
    expect(autostartOn(file)).toBe(false);
  });

  it('follows a moved app, but leaves an entry the desktop switched off alone', () => {
    refreshAutostart(['/new'], file);
    expect(autostartOn(file)).toBe(false); // never adds one by itself
    setAutostart(true, ['/old'], file);
    refreshAutostart(['/new'], file);
    expect(readFileSync(file, 'utf8')).toContain('Exec="/new"');
    const off = `${autostartEntry(['/old'])}X-GNOME-Autostart-enabled=false\n`;
    writeFileSync(file, off);
    expect(autostartOn(file)).toBe(false);
    refreshAutostart(['/new'], file);
    expect(readFileSync(file, 'utf8')).toBe(off);
  });
});
