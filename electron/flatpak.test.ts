import { describe, expect, it } from 'vitest';
import { autostartEntry, autostartPath } from './autostart';
import { flatpakCommand, hostEnv } from './flatpak';
import { candidateDirs } from './mindwtr';

const sandbox = { FLATPAK_ID: 'com.supernovaria.intendwtr', XDG_CONFIG_HOME: '/home/a/.var/app/com.supernovaria.intendwtr/config', XDG_DATA_HOME: '/home/a/.var/app/com.supernovaria.intendwtr/data' };

describe('as a Flatpak', () => {
  it("looks in the person's own folders, not the sandbox's", () => {
    expect(candidateDirs('linux', hostEnv(sandbox), '/home/a')[0]).toEqual({ config: '/home/a/.config/mindwtr', data: '/home/a/.local/share/mindwtr' });
    expect(autostartPath(hostEnv({ ...sandbox, HOST_XDG_CONFIG_HOME: '/cfg' }), '/home/a')).toBe('/cfg/autostart/intendwtr.desktop');
  });

  it('starts at login through flatpak', () => {
    expect(autostartEntry(flatpakCommand(sandbox)!)).toContain('\nExec="flatpak" "run" "com.supernovaria.intendwtr"\n');
  });

  it('changes nothing elsewhere', () => {
    const env = { XDG_CONFIG_HOME: '/cfg' };
    expect(hostEnv(env)).toBe(env);
    expect(flatpakCommand(env)).toBeNull();
  });
});
