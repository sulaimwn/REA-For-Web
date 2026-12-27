// Who knows best what an app is called: the app, or what it came in.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { StudioProject } from '@rea-studio/schema';
import { withInstaller } from '../src/installer.js';

it('an Electron app’s own name and version count, and a program goes by its installer’s', () => {
  const of = (appKind: string, version: string | null, productName?: string) => ({ target: { name: 'notes-dev', version, appKind, ...(productName ? { about: { productName, license: 'MIT' } } : {}) } }) as unknown as StudioProject;
  const told = (p: StudioProject) => { const { target, installer } = withInstaller(p, { file: 'Notes-Setup.exe', about: { name: 'Notes', version: '1.2.0' }, installing: { rights: null, acts: [] } }); return [target.about?.productName, target.version, installer?.file]; };
  assert.deepEqual(told(of('electron', '1.2.1', 'Notes Desktop')), ['Notes Desktop', '1.2.1', 'Notes-Setup.exe']);
  assert.deepEqual(told(of('electron', null)), ['Notes', '1.2.0', 'Notes-Setup.exe']);
  assert.deepEqual(told(of('native', '1.2.0-1-g232ccd588', 'Notes GUI client')), ['Notes', '1.2.0', 'Notes-Setup.exe']);
  // A ZIP installs nothing, and may say nothing.
  const same = withInstaller(of('native', '3.1', 'Notes GUI client'), { file: 'notes.zip', about: {}, installing: null });
  assert.deepEqual([same.target.about?.productName, same.target.version, same.installer], ['Notes GUI client', '3.1', undefined]);
});
