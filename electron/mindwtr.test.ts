import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { candidateDirs, resolve } from './mindwtr';

describe('where Mindwtr keeps its config and data', () => {
  it('macOS: subfolders first, then the older flat folder, each also for the App Store build', () => {
    const support = '/Users/a/Library/Application Support/mindwtr';
    const container = '/Users/a/Library/Containers/tech.dongdongbh.mindwtr/Data/Library/Application Support/mindwtr';
    expect(candidateDirs('darwin', { XDG_CONFIG_HOME: '/ignored' }, '/Users/a')).toEqual([
      { config: `${support}/config`, data: `${support}/data` },
      { config: `${container}/config`, data: `${container}/data` },
      { config: support, data: support },
      { config: container, data: container },
    ]);
  });

  it('Linux: separate config and data folders, then Flatpak and snap', () => {
    expect(candidateDirs('linux', {}, '/home/a')).toEqual([
      { config: '/home/a/.config/mindwtr', data: '/home/a/.local/share/mindwtr' },
      { config: '/home/a/.var/app/tech.dongdongbh.mindwtr/config/mindwtr', data: '/home/a/.var/app/tech.dongdongbh.mindwtr/data/mindwtr' },
      { config: '/home/a/snap/mindwtr/current/.config/mindwtr', data: '/home/a/snap/mindwtr/current/.local/share/mindwtr' },
    ]);
  });

  it('Linux: honours absolute XDG folders and ignores relative ones', () => {
    expect(candidateDirs('linux', { XDG_CONFIG_HOME: '/cfg', XDG_DATA_HOME: 'relative' }, '/home/a')[0]).toEqual({
      config: '/cfg/mindwtr',
      data: '/home/a/.local/share/mindwtr',
    });
  });

  describe.skipIf(process.platform !== 'win32')('Windows', () => {
    let local: string;
    beforeEach(() => {
      local = mkdtempSync(join(tmpdir(), 'intendwtr-'));
    });
    afterEach(() => rmSync(local, { recursive: true, force: true }));

    it('Store build before the others, and the flat folders last', () => {
      mkdirSync(join(local, 'Packages', 'DongdaLi.Mindwtr_abc'), { recursive: true });
      mkdirSync(join(local, 'Packages', 'Other_abc'), { recursive: true });
      const dirs = candidateDirs('win32', { LOCALAPPDATA: local, APPDATA: 'C:\\Users\\a\\AppData\\Roaming' }, 'C:\\Users\\a');
      expect(dirs).toHaveLength(4);
      expect(dirs[0].config).toMatch(/DongdaLi\.Mindwtr_abc\\LocalCache\\Roaming\\mindwtr\\config$/);
      expect(dirs[0].data).toMatch(/DongdaLi\.Mindwtr_abc\\LocalCache\\Roaming\\mindwtr\\data$/);
      expect(dirs[1]).toEqual({ config: 'C:\\Users\\a\\AppData\\Roaming\\mindwtr\\config', data: 'C:\\Users\\a\\AppData\\Roaming\\mindwtr\\data' });
      expect(dirs[2].config).toMatch(/Roaming\\mindwtr$/);
      expect(dirs[3]).toEqual({ config: 'C:\\Users\\a\\AppData\\Roaming\\mindwtr', data: 'C:\\Users\\a\\AppData\\Roaming\\mindwtr' });
    });
  });

  describe('reading it', () => {
    let root: string;
    beforeEach(() => {
      vi.stubEnv('INTENDWTR_API_PORT', '');
      vi.stubEnv('INTENDWTR_API_TOKEN', '');
      root = mkdtempSync(join(tmpdir(), 'intendwtr-'));
    });
    afterEach(() => {
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    });

    it('takes port and token from the first folder that has a config, with its data folder', () => {
      const flat = join(root, 'flat');
      const data = join(root, 'share');
      mkdirSync(flat);
      writeFileSync(join(flat, 'config.toml'), 'local_api_enabled = "true"\nlocal_api_port = "3999"\n');
      writeFileSync(join(flat, 'secrets.toml'), 'local_api_token = "abc"\n');
      const found = resolve([
        { config: join(root, 'missing'), data: join(root, 'nowhere') },
        { config: flat, data },
      ]);
      expect(found).toMatchObject({ port: 3999, token: 'abc', enabledInConfig: true, configDir: flat, dataDir: data });
    });

    it('says so when there is no Mindwtr', () => {
      expect(resolve([])).toMatchObject({ token: null, configDir: null, dataDir: null });
    });
  });
});
