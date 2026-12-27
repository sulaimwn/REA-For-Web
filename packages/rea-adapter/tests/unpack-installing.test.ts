// What installers do besides copying files, read out of ones that really do it. See "installers that do more" in
// fixtures/archives/make.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InstallerAct } from '@rea-studio/schema';
import { openPackage } from '../src/unpack/package.js';
import { made } from './helpers/archives.js';

const actsOf = async (name: string) => { const found = await openPackage(made(name), name); assert.ok(found?.installing, name); return found.installing; };
const of = <A extends InstallerAct['act']>(acts: InstallerAct[], act: A) => acts.filter((a): a is Extract<InstallerAct, { act: A }> => a.act === act);

describe('what an installer does', () => {
  it('is in the manifest of a Windows app package', async () => {
    const { acts } = await actsOf('acts.msix');
    assert.deepEqual(acts, [{ act: 'registers', what: 'link', name: 'tinynotes' }, { act: 'registers', what: 'file-type', name: '.tiny' }, { act: 'registers', what: 'start-up', name: 'TinyNotes' }]);
  });

  it('says whose rights it asks for', async () => {
    assert.equal((await actsOf('acts.nsis.exe')).rights, 'administrator');
    assert.equal((await actsOf('lzma-each.nsis.exe')).rights, 'user');
    assert.deepEqual(await actsOf('squirrel.exe'), { rights: null, acts: [] });
  });

  it('is nothing for what isn’t installed', async () => {
    for (const name of ['plain.zip', 'solid-bcj2.7z']) assert.equal((await openPackage(made(name), name))!.installing, null, name);
  });
});
