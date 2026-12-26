// Compiled programs with more to say than our small samples: windows and buttons, classes with a job, libraries packed
// inside, and code that lost its names.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Evidence, StudioEdge, StudioNode, StudioProject, TargetInfo } from '@rea-studio/schema';
import { plainText, type Anatomy, type Path } from '../src/index.js';
import { draw, project, type App } from './apps.js';

const seen: Evidence = { state: 'observed', confidence: 'exact', authority: 'artifact-bytes', extractor: 'first-look', location: { kind: 'artifact-path', file: 'app.exe' }, limitations: [] };
const origin = { source: 'studio-heuristic', heuristic: 'first-look', basis: 'Read.' } as const;
type Made = { id: string; kind: StudioNode['kind'] } & Record<string, unknown>;
const link = (source: string, target: string, details: StudioEdge['details'] = {}, relation: StudioEdge['relation'] = 'calls'): StudioEdge => ({ id: `${source} ${target}`, source, target, relation, details, origin, evidence: seen });
async function app(sample: string, target: Partial<TargetInfo>, nodes: Made[], edges: StudioEdge[]): Promise<App> {
  const base = project(sample);
  return draw({ ...base, target: { ...base.target, about: {}, ...target }, analysis: { ...base.analysis, engine: { package: 'rea-for-web', version: '1', operation: 'first-look' } }, findings: base.findings.map((f) => ({ ...f, count: nodes.filter((n) => n.kind === 'native-function').length })), nodes: nodes.map((n) => ({ label: n.id, origin, evidence: [seen], ...n }) as unknown as StudioNode), edges } as StudioProject);
}
const said = (a: Anatomy) => a.summary.map(plainText).join('\n');
const card = (a: Anatomy, title: string | RegExp) => a.lanes.flatMap((l) => l.cards).find((c) => (typeof title === 'string' ? c.title === title : title.test(c.title)));
const steps = (p: Path | undefined) => p?.steps.map((s) => plainText(s.text));

describe('a .NET program with windows', () => {
  const type = (fullName: string, base?: string): Made => ({ id: `type ${fullName}`, kind: 'managed-type', fullName, namespace: fullName.split('.').slice(0, -1).join('.'), name: fullName.split(/[./]/u).at(-1)!, compilerGenerated: false, fields: [], ...(base ? { extends: base } : {}) });
  const method = (declaringType: string, name: string, more: object = {}): Made => ({ id: `${declaringType}.${name}`, kind: 'managed-method', declaringType, name, ilSize: 9, pinvoke: false, entryPoint: false, ...more });
  const borrowed = (declaringType: string, name: string): Made => ({ id: `${declaringType}::${name}`, kind: 'external-member', declaringType, name, parameterTypes: [], returnType: 'void' });
  const program: Made = { id: 'assembly', kind: 'assembly', name: 'Notes', version: '1.0', moduleName: 'Notes.exe', mvid: null, architecture: 'anycpu', runtimeVersion: 'v4.0.30319', framework: '.NET 8.0', ilOnly: true, entryPoint: 'Notes.Program.Main', references: [{ name: 'PresentationFramework', version: '8.0.0.0' }], resources: [] };

  it('says what each class is, what a click does, and whose code is packed in with it', async () => {
    const { anatomy } = await app('tiny-dotnet.rea-7.2.0.json', { about: { description: 'Keeps notes.' } }, [
      program, type('Notes.Program'), type('Notes.BaseWindow', 'System.Windows.Window'), type('Notes.MainWindow', 'Notes.BaseWindow'), type('Notes.Store'), type('Newtonsoft.Json.JsonConvert'), type('Notes.Texts'),
      method('Notes.Program', 'Main', { entryPoint: true }), method('Notes.MainWindow', 'InitializeComponent'), method('Notes.MainWindow', 'Save_Click'), method('Notes.Store', 'Write'), method('Newtonsoft.Json.JsonConvert', 'SerializeObject'), method('Notes.Texts', 'get_ResourceManager'), method('Notes.Texts', 'get_Title'),
      method('Notes.Store', '<Write>b__0'), method('Notes.Store', 'System.IDisposable.Dispose'),
      borrowed('System.IO.File', 'WriteAllText'), borrowed('System.Windows.Window', 'Show'),
    ], [
      link('Notes.Program.Main', 'Notes.MainWindow.InitializeComponent'), link('Notes.MainWindow.InitializeComponent', 'System.Windows.Window::Show'), link('Notes.MainWindow.InitializeComponent', 'Notes.MainWindow.Save_Click', { mechanism: 'ldftn', event: 'Click' }),
      link('Notes.MainWindow.Save_Click', 'Notes.Store.Write'), link('Notes.Store.Write', 'Newtonsoft.Json.JsonConvert.SerializeObject'), link('Notes.Store.<Write>b__0', 'System.IO.File::WriteAllText'),
    ]);
    assert.match(said(anatomy), /In its authors’ words: “Keeps notes”\.\nIt’s made for \.NET 8\.0, with WPF, a Windows toolkit for windows and buttons\./u);
    assert.match(said(anatomy), /A library is packed into the same file: Newtonsoft\.Json\./u);
    assert.equal(card(anatomy, 'MainWindow')!.note, 'a window', 'by way of a class of its own');
    assert.equal(card(anatomy, 'Store')!.note, null);
    assert.deepEqual(card(anatomy, 'Store')!.rows.map((r) => r.label).sort(), ['IDisposable.Dispose()', 'Write()'], 'a function inside another isn’t listed, and an interface is named shortly');
    assert.ok(card(anatomy, 'A library packed into it')!.rows.some((r) => r.label === 'Newtonsoft.Json') && !card(anatomy, 'JsonConvert') && !card(anatomy, 'Texts'));
    assert.deepEqual(steps(anatomy.paths[0]), ['On the event Click, MainWindow runs Save_Click()', 'MainWindow.Save_Click() calls Store.Write()', 'Files: it calls File.WriteAllText()']);
    assert.equal(anatomy.paths[0]!.title, 'MainWindow.Save_Click()');
    assert.ok(!anatomy.paths.some((p) => steps(p)!.some((s) => /InitializeComponent\(\) calls MainWindow\.Save_Click/u.test(s))), 'handing a method over isn’t calling it');
  });
});

describe('a program without names', () => {
  const fn = (address: number, more: object = {}): Made => ({ id: `fn ${address}`, kind: 'native-function', address: `0x${address.toString(16)}`, name: `FUN_${address.toString(16).padStart(8, '0')}`, entryPoint: false, ...more });
  const borrowed = (library: string, entryPoint: string): Made => ({ id: `${library} ${entryPoint}`, kind: 'native-import', library, entryPoint, managedName: null, callingConvention: null, charSet: null });

  it('is told by where it starts, what its functions say, its classes and the libraries inside', async () => {
    const many = Array.from({ length: 60 }, (_, i) => fn(0x5000 + i * 16));
    const { anatomy } = await app('tiny-native.rea-7.2.0.json', { madeWith: 'Visual C++ 2022' }, [
      { id: 'program', kind: 'file', path: '', fileKind: 'other', bytes: 1, parseStatus: null, analysisIssue: null },
      fn(0x1000, { name: 'entry', entryPoint: true }), fn(0x2000, { startsHere: 'The start-up code calls it.', texts: ['usage: notes [file]'] }), fn(0x3000, { texts: ['kernel32.dll', 'could not save the note to disk'] }), fn(0x4000),
      fn(0x4100, { name: 'Document::virtual_1' }), fn(0x4200, { name: 'Document::virtual_2' }), fn(0x4300, { name: 'app::View::virtual_1' }), ...many,
      borrowed('KERNEL32.dll', 'CreateFileW'), borrowed('KERNEL32.dll', 'WriteFile'), { id: 'zlib', kind: 'package', name: 'zlib', version: '1.3.1', path: '', main: null },
    ], [link('fn 4096', 'fn 8192'), link('fn 8192', 'fn 16384', { mechanism: 'address' }), link('fn 16384', 'fn 12288'), link('fn 12288', 'KERNEL32.dll CreateFileW'), link('fn 12288', 'KERNEL32.dll WriteFile')]);
    assert.match(said(anatomy), /It was made with Visual C\+\+ 2022\.\nIts own code probably starts in FUN_00002000\. The start-up code calls it\./u);
    assert.match(said(anatomy), /This site found 67 functions/u);
    assert.match(said(anatomy), /Texts near its start give away what it does: “usage: notes \[file\]”\./u);
    assert.match(said(anatomy), /It kept the names of two classes, such as Document and app::View\./u);
    assert.match(said(anatomy), /The code of a library is part of it: zlib 1\.3\.1\./u);
    assert.deepEqual(card(anatomy, 'Its classes')!.rows.map((r) => [r.label, r.detail]), [['Document', 'two functions'], ['app::View', 'one function']]);
    assert.deepEqual(card(anatomy, 'A library inside')!.rows.map((r) => [r.label, r.detail]), [['zlib', '1.3.1']]);
    assert.equal(anatomy.lanes.flatMap((l) => l.cards).flatMap((c) => c.rows).find((r) => r.id === 'fn 12288')!.detail, 'files, “could not save the note to disk”');
    const path = anatomy.paths.find((p) => p.id === 'fn 12288')!;
    assert.deepEqual([path.title, path.code], ['“could not save the note to disk”', false]);
    assert.deepEqual(steps(path)!.slice(0, 2), ['FUN_00002000 hands over FUN_00004000, for something to call later', 'FUN_00004000 calls FUN_00003000']);
  });

  it('says so when the real one is packed inside', async () => {
    for (const [by, words] of [['UPX', /unpacks the real program when it starts/u], ['PyInstaller', /It’s a Python program/u]] as const) {
      const { anatomy } = await app('tiny-native.rea-7.2.0.json', { madeWith: by }, [{ id: 'program', kind: 'file', path: '', fileKind: 'other', bytes: 1, parseStatus: null, analysisIssue: null }, fn(0x1000, { name: 'entry', entryPoint: true })], []);
      assert.match(said(anatomy), words);
    }
  });
});
