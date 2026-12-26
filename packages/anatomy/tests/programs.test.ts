// Compiled programs with more to say than our small samples: windows and buttons, classes with a job, libraries packed
// inside, and code that lost its names.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Evidence, StudioEdge, StudioNode, StudioProject, TargetInfo } from '@rea-studio/schema';
import { plainText, purposeOf, type Anatomy, type Path } from '../src/index.js';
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

  it('says of a class only what the methods it calls are really for', async () => {
    const outside: [string, string][] = [['System.GC', 'SuppressFinalize'], ['System.Environment', 'get_CurrentManagedThreadId'], ['System.IO.ErrorEventArgs', '.ctor'], ['System.Security.SecureString', 'AppendChar'], ['System.Web.HttpUtility', 'UrlEncode'], ['System.Diagnostics.Process', 'GetProcesses']];
    const classes = outside.map(([type]) => type.split('.').at(-1)!);
    const make = (more: Made[] = []) => app('tiny-dotnet.rea-7.2.0.json', {}, [
      { ...program, references: [{ name: 'System.Web', version: '4.0.0.0' }], entryPoint: null }, ...classes.flatMap((c) => [type(`Notes.Uses${c}`), method(`Notes.Uses${c}`, 'Go')]), ...outside.map(([type, name]) => borrowed(type, name)), ...more,
    ], outside.map(([type, name], i) => link(`Notes.Uses${classes[i]}.Go`, `${type}::${name}`)));
    const { anatomy } = await make();
    assert.deepEqual(said(anatomy).split('\n').filter((l) => l.includes('(Go())')), ['UsesProcess reads system details (Go()).'], 'none of the others reaches anything outside');
    assert.doesNotMatch(said(anatomy), /ASP\.NET/u, 'a helper for web addresses makes no website');
    assert.match(said((await make([borrowed('System.Web.UI.Page', 'get_Request')])).anatomy), /ASP\.NET/u);
  });

  it('names the other files it uses, and follows what it hands over to run later', async () => {
    const from = (library: string, declaringType: string, name: string) => ({ ...borrowed(declaringType, name), library });
    const { anatomy } = await app('tiny-dotnet.rea-7.2.0.json', {}, [
      program, type('Notes.Program'), type('Notes.One.Page'), type('Notes.Two.Page'), method('Notes.Program', 'Main', { entryPoint: true }), method('Notes.Program', 'Work'), method('Notes.One.Page', 'Show'), method('Notes.Two.Page', 'Show'),
      from('GitHub', 'GitHub.HostProvider', '.ctor'), from('Core', 'Core.Application', 'Run'), from('Newtonsoft.Json', 'Newtonsoft.Json.JsonConvert', 'SerializeObject'), borrowed('System.Threading.Thread', '.ctor'),
    ], [link('Notes.Program.Main', 'Notes.Program.Work', { mechanism: 'ldftn' }), link('Notes.Program.Main', 'System.Threading.Thread::.ctor'), link('Notes.Program.Work', 'GitHub.HostProvider::.ctor'), link('Notes.Program.Work', 'Core.Application::Run'), link('Notes.Program.Work', 'Newtonsoft.Json.JsonConvert::SerializeObject')]);
    assert.match(said(anatomy), /It also uses three files that aren’t part of \.NET: GitHub\.dll, Core\.dll and Newtonsoft\.Json\.dll\./u);
    assert.deepEqual(card(anatomy, 'From GitHub.dll')!.rows.map((r) => r.label), ['new HostProvider()']);
    assert.equal(card(anatomy, 'From Newtonsoft.Json.dll'), undefined, 'a library whose use is known is with the others of its kind');
    assert.deepEqual(steps(anatomy.paths[0]), ['Program.Main() hands over Program.Work(), for something to call later', 'From GitHub.dll: it calls new HostProvider()', 'From Core.dll: it calls Application.Run()']);
    assert.match(said(anatomy), /One\.Page and Two\.Page/u, 'classes that share a name are told apart');
  });

  it('that is a library is followed from what other programs can call', async () => {
    const { anatomy } = await app('tiny-dotnet.rea-7.2.0.json', {}, [
      { ...program, entryPoint: null }, type('Notes.Store'), method('Notes.Store', 'Save', { exported: true }), method('Notes.Store', 'Write'), method('Notes.Store', 'get_Path', { exported: true }), borrowed('System.IO.File', 'WriteAllText'),
    ], [link('Notes.Store.Save', 'Notes.Store.Write'), link('Notes.Store.Write', 'System.IO.File::WriteAllText'), link('Notes.Store.get_Path', 'System.IO.File::WriteAllText')]);
    assert.deepEqual(anatomy.paths.map((p) => p.title), ['Store.Save()']);
    assert.deepEqual(steps(anatomy.paths[0]), ['Another program calls Store.Save()', 'Store.Save() calls Store.Write()', 'Files: it calls File.WriteAllText()']);
  });
});

describe('a Go program', () => {
  const HOME = 'github.com/example/notes';
  let next = 0x1000;
  const fn = (pack: string, name: string, more: object = {}): Made => ({ id: `${pack} ${name}`, kind: 'native-function', address: `0x${(next += 16).toString(16)}`, name: `${pack.split('/').at(-1)}.${name}`, package: pack, entryPoint: false, ...more });
  const module: Made = { id: 'module', kind: 'package', name: HOME, version: 'v1.2.0', path: '', main: 'main.main' };
  const lib = (name: string, version: string): Made => ({ id: name, kind: 'package', name, version, path: '', main: null });

  it('is told by its packages, by what each uses of Go’s library, and by the libraries it calls', async () => {
    const { anatomy, ix, project: made } = await app('tiny-native.rea-7.2.0.json', { madeWith: 'Go 1.26.8' }, [
      { id: 'program', kind: 'file', path: '', fileKind: 'other', bytes: 1, parseStatus: null, analysisIssue: null }, module, lib('github.com/spf13/cobra', 'v1.10.2'), lib('golang.org/x/sys', 'v0.30.0'),
      fn('main', 'main'), fn('main', 'main.func1'), fn('main', 'run'), fn(`${HOME}/internal/store`, 'Store.Save'), fn(`${HOME}/internal/store`, 'Store.path'), fn(`${HOME}/internal/sync`, 'Push'), fn(`${HOME}/internal/sync`, 'Push.Load.func1'),
      fn('os', 'WriteFile'), fn('os', 'UserHomeDir'), fn('os', 'underlyingErrorIs'), fn('os', 'File.Write'), fn('net/http', 'Client.Do'), fn('net/http', 'Header.Get'), fn('os/exec', 'Cmd.Run'), fn('fmt', 'Println'), fn('runtime', 'gopanic'), fn('github.com/spf13/cobra', 'Command.Execute'),
    ], [
      link('main main', 'main main.func1', { mechanism: 'address' }), link('main main.func1', 'main run'), link('main run', `${HOME}/internal/store Store.Save`), link('main run', 'github.com/spf13/cobra Command.Execute'), link('main run', 'fmt Println'), link('main run', 'runtime gopanic'),
      link(`${HOME}/internal/store Store.Save`, 'os WriteFile'), link(`${HOME}/internal/store Store.Save`, `${HOME}/internal/store Store.path`), link(`${HOME}/internal/store Store.path`, 'os UserHomeDir'), link(`${HOME}/internal/store Store.Save`, 'os underlyingErrorIs'), link('main run', 'os File.Write'),
      link('main run', `${HOME}/internal/sync Push`), link(`${HOME}/internal/sync Push`, `${HOME}/internal/sync Push.Load.func1`), link(`${HOME}/internal/sync Push.Load.func1`, 'net/http Client.Do'), link(`${HOME}/internal/sync Push`, 'net/http Header.Get'), link(`${HOME}/internal/sync Push`, 'os/exec Cmd.Run'),
    ]);
    assert.match(said(anatomy), /^It’s written in Go 1\.26\.8, which keeps the names of all \d+ functions\.\nIt starts in main\(\) and has two packages of its own: internal\/(?:store|sync) and internal\/(?:store|sync)\.\n/u);
    assert.match(said(anatomy), /internal\/store reads or writes files and reads system details \(Store\.(?:Save|path)\(\) and Store\.(?:Save|path)\(\)\)\./u);
    assert.match(said(anatomy), /internal\/sync uses the network and starts or controls other programs \(Push\(\)\)\./u);
    assert.match(said(anatomy), /Its own code calls one library: github\.com\/spf13\/cobra\./u);
    assert.deepEqual(card(anatomy, 'internal/sync')!.rows.map((r) => [r.label, r.detail, r.ids.length]), [['Push()', 'network, other programs', 2]], 'with the small functions inside it');
    assert.deepEqual(card(anatomy, 'Files')!.rows.map((r) => r.label), ['os.WriteFile()'], 'what goes through an open file, or came along from inside, proves nothing');
    assert.deepEqual(card(anatomy, 'One library')!.rows.map((r) => [r.label, r.detail]), [['spf13/cobra', 'v1.10.2']]);
    assert.deepEqual(card(anatomy, '1 more inside')!.rows.map((r) => r.label), ['golang.org/x/sys']);
    assert.ok(!anatomy.lanes.flatMap((l) => l.cards).flatMap((c) => c.rows).some((r) => r.label.includes('gopanic')));
    assert.deepEqual(steps(anatomy.paths.find((p) => p.title === 'store.Store.Save()')), ['main.main() calls main.run()', 'main.run() calls store.Store.Save()', 'Files: it calls os.WriteFile()']);
    const words = (id: string) => purposeOf(ix, made.nodes.find((n) => n.id === id)!);
    assert.deepEqual([words('os WriteFile'), words('runtime gopanic'), words('main run')], ['It’s one of the functions of Go’s own library for files.', 'Every Go program has it, whoever wrote it.', null]);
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
    assert.match(said(anatomy), /Near its start it says “usage: notes \[file\]”\./u);
    assert.match(said(anatomy), /It kept the names of two classes, such as Document and app::View\./u);
    assert.match(said(anatomy), /The code of a library is part of it: zlib 1\.3\.1\./u);
    assert.deepEqual(card(anatomy, 'Its classes')!.rows.map((r) => [r.label, r.detail]), [['Document', 'two functions'], ['app::View', 'one function']]);
    assert.deepEqual(card(anatomy, 'A library inside')!.rows.map((r) => [r.label, r.detail]), [['zlib', '1.3.1']]);
    assert.equal(anatomy.lanes.flatMap((l) => l.cards).flatMap((c) => c.rows).find((r) => r.id === 'fn 12288')!.detail, 'files, “could not save the note to disk”');
    const path = anatomy.paths.find((p) => p.id === 'fn 12288')!;
    assert.deepEqual([path.title, path.code], ['“could not save the note to disk”', false]);
    assert.deepEqual(steps(path)!.slice(0, 2), ['FUN_00002000 hands over FUN_00004000, for something to call later', 'FUN_00004000 calls FUN_00003000']);
  });

  it('is quoted with what it says when all goes well, from as far as it takes', async () => {
    const say = async (...texts: string[][]) => said((await app('tiny-native.rea-7.2.0.json', {}, [
      fn(0x1000, { name: 'entry', entryPoint: true }), fn(0x2000, { startsHere: 'The start-up code calls it.' }), ...texts.map((t, i) => fn(0x3000 + i * 16, { texts: t })),
    ], [link('fn 4096', 'fn 8192'), ...texts.map((_, i) => link(i ? `fn ${0x3000 + (i - 1) * 16}` : 'fn 8192', `fn ${0x3000 + i * 16}`))])).anatomy).split('\n').find((l) => l.startsWith('Near its start'));
    assert.equal(await say(['could not open the file', 'Always on top']), 'Near its start it says “Always on top”.');
    assert.equal(await say(['Unknown version %d', 'invalid argument', 'Kernel event creation failed']), undefined, 'errors say nothing about a program');
    assert.equal(await say(['out of memory'], ['Always on top'], ['usage: git [--version] [--help] <command>', 'Always on top']), 'Near its start it says “usage: git [--version] [--help] <command>” and “Always on top”.', 'help first, and nothing twice');
  });

  it('or a library says what it offers, what it needs, and which functions come from where', async () => {
    const { anatomy } = await app('tiny-linux.rea-7.2.0.json', { format: 'elf', needs: ['libcurl.so.4', 'libc.so.6'] }, [
      fn(0x1000, { name: '_notes_debug', exported: true }), fn(0x2000, { name: 'notes_open', exported: true }), fn(0x3000), fn(0x4000, { name: 'notes_version', exported: true }), fn(0x5000, { name: '__cxa_guard_acquire', exported: true }),
      borrowed('libc.so.6', 'open'), borrowed('libc.so.6', 'printf'), borrowed('libcurl.so.4', 'curl_easy_perform'), borrowed('libnotes-core.so.2', 'core_start'), borrowed('libnotes-core.so.2', 'XXH3_64bits_digest'),
    ], [link('fn 8192', 'fn 12288'), link('fn 12288', 'libc.so.6 open'), link('fn 16384', 'libc.so.6 printf')]);
    assert.match(said(anatomy), /It’s a library\. It offers other programs three functions: notes_open, notes_version and _notes_debug\.\nIt needs libcurl\.so\.4 and libc\.so\.6 to start\.\nIt borrows five functions, including ones for files and the network\. Three come from other libraries: libcurl\.so\.4 and libnotes-core\.so\.2\./u);
    assert.deepEqual(card(anatomy, 'What it offers')!.rows.map((r) => r.label), ['notes_open', 'notes_version', '_notes_debug']);
    assert.deepEqual(card(anatomy, 'From libnotes-core.so.2')!.rows.map((r) => r.label).sort(), ['XXH3_64bits_digest', 'core_start'], 'a checksum isn’t a window');
    assert.deepEqual(anatomy.paths.map((p) => [p.title, steps(p)]), [['notes_open', ['Another program calls notes_open', 'notes_open calls FUN_00003000', 'Files: it calls open']]]);
  });

  it('has classes of its own and of libraries', async () => {
    const { anatomy } = await app('tiny-native.rea-7.2.0.json', {}, [
      fn(0x1000, { name: 'entry', entryPoint: true }), fn(0x2000, { startsHere: 'The start-up code calls it.' }), ...Array.from({ length: 50 }, (_, i) => fn(0x5000 + i * 16)),
      ...['QFileEngine', 'QHttpEngine', 'winrt::impl::root', 'notes::Store', 'notes::Sync'].flatMap((c, i) => [1, 2].map((n) => fn(0x9000 + i * 64 + n * 16, { name: `${c}::virtual_${n}` }))),
    ], [link('fn 4096', 'fn 8192')]);
    assert.match(said(anatomy), /It kept the names of two classes, such as notes::Store and notes::Sync\. 3 more look like ones of libraries\./u);
    assert.deepEqual([card(anatomy, 'Its classes')!.rows.length, card(anatomy, 'Classes of libraries')!.rows.length, card(anatomy, 'Classes of libraries')!.quiet], [2, 3, true]);
  });

  it('says so when the real one is packed inside', async () => {
    for (const [by, words] of [['UPX', /unpacks the real program when it starts/u], ['PyInstaller', /It’s a Python program/u]] as const) {
      const { anatomy } = await app('tiny-native.rea-7.2.0.json', { madeWith: by }, [{ id: 'program', kind: 'file', path: '', fileKind: 'other', bytes: 1, parseStatus: null, analysisIssue: null }, fn(0x1000, { name: 'entry', entryPoint: true })], []);
      assert.match(said(anatomy), words);
    }
  });
});
