// .NET (T021): the tiny-dotnet fixture against its answer key
// (fixtures/sample-apps/tiny-dotnet/ANSWER-KEY.md).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { DOTNET_FINDING_CATEGORIES, DOTNET_STRING_FINDING_CATEGORIES, NODE_KINDS, RELATIONS, type ExternalMemberNode, type StudioNode, type StudioProject } from '@rea-studio/schema';
import { adaptReaResult, isManagedBundle, ReaOutputError, toStudioProject } from '../src/index.js';

const samples = new URL('../../../../fixtures/samples/', import.meta.url);
const raw = JSON.parse(readFileSync(new URL('tiny-dotnet.rea-6.4.0.json', samples), 'utf8')) as Record<string, unknown>;
const opts = { reaVersion: '6.4.0' };
const { project, report } = adaptReaResult(raw, opts);
const of = <K extends StudioNode['kind']>(kind: K) => project.nodes.filter((n): n is Extract<StudioNode, { kind: K }> => n.kind === kind);
const byId = new Map(project.nodes.map((n) => [n.id, n]));
const name = (id: string) => {
  const n = byId.get(id);
  if (!n) return '?';
  if (n.kind === 'managed-method') return `${n.declaringType}.${n.name}`;
  if (n.kind === 'external-member' || n.kind === 'assembly') return n.name;
  if (n.kind === 'native-import') return `${n.library}!${n.entryPoint}`;
  if (n.kind === 'managed-type') return n.fullName;
  return n.label;
};
const callsFrom = (method: string) =>
  project.edges.filter((e) => e.relation === 'calls' && name(e.source) === method).map((e) => name(e.target)).sort();

describe('tiny-dotnet (.NET) adapter', () => {
  it('recognizes the bundle and identifies a .NET program', () => {
    assert.equal(isManagedBundle(raw), true);
    assert.equal(project.target.appKind, 'dotnet');
    assert.equal(project.target.format, 'pe');
    assert.equal(project.target.name, 'TinyNotes');
    assert.equal(project.target.version, '1.2.3.0');
    assert.match(project.id, /^[a-f0-9]{64}$/);
    assert.equal(project.analysis.engine.operation, 'project_managed_application_graph');
  });

  it('builds one assembly node with references, resources and the entry point', () => {
    const [assembly] = of('assembly');
    assert.equal(of('assembly').length, 1);
    assert.ok(assembly);
    assert.equal(assembly.moduleName, 'TinyNotes.exe');
    assert.equal(assembly.entryPoint, 'TinyNotes.Program.Main');
    assert.equal(assembly.architecture, 'anycpu');
    assert.equal(assembly.ilOnly, true);
    assert.deepEqual(assembly.references.map((r) => r.name), ['mscorlib', 'System.Net.Http']);
    assert.deepEqual(assembly.resources, [{ name: 'TinyNotes.Strings.txt', bytes: 29, embedded: true }]);
    // The artifact and module records are folded in, keeping their evidence.
    assert.ok(assembly.evidence.length >= 3);
  });

  it('keeps every type and method, with fields listed on their type', () => {
    assert.equal(of('managed-type').length, 6);
    assert.equal(of('managed-method').length, 10);
    const store = of('managed-type').find((t) => t.fullName === 'TinyNotes.NoteStore');
    assert.deepEqual(store?.fields, ['root']);
    assert.equal(of('managed-type').filter((t) => t.compilerGenerated).length, 2); // <Module>, <PushAsync>d__0
    assert.equal(of('managed-method').find((m) => m.entryPoint)?.name, 'Main');
  });

  it('finds the three P/Invoke native calls and links their declaring methods', () => {
    const imports = of('native-import').map((i) => `${i.library}!${i.entryPoint}:${i.callingConvention}`).sort();
    assert.deepEqual(imports, ['kernel32.dll!GetTickCount64:winapi', 'tinycrypto.dll!seal_note:cdecl', 'user32.dll!MessageBoxW:winapi']);
    const pinvokes = of('managed-method').filter((m) => m.pinvoke).map((m) => m.name).sort();
    assert.deepEqual(pinvokes, ['GetTickCount64', 'MessageBoxW', 'SealNote']);
    const sealImport = project.edges.find((e) => e.relation === 'imports' && name(e.source) === 'TinyNotes.Native.SealNote');
    assert.equal(sealImport && name(sealImport.target), 'tinycrypto.dll!seal_note');
  });

  it('draws the call graph from REA call edges, including file and network APIs', () => {
    assert.deepEqual(callsFrom('TinyNotes.Program.Main').filter((n) => n.startsWith('TinyNotes.')), [
      'TinyNotes.Native.GetTickCount64',
      'TinyNotes.Native.MessageBoxW',
      'TinyNotes.Native.SealNote',
      'TinyNotes.NoteStore..ctor',
      'TinyNotes.NoteStore.Load',
      'TinyNotes.NoteStore.Save',
      'TinyNotes.Sync.PushAsync',
    ]);
    assert.ok(callsFrom('TinyNotes.NoteStore.Save').includes('WriteAllText'));
    assert.ok(callsFrom('TinyNotes.NoteStore.Load').includes('ReadAllText'));
    assert.ok(callsFrom('<PushAsync>d__0.MoveNext').includes('PostAsync'));
    // REA doesn't name generic instantiations (method-spec targets); they're reported, not invented.
    assert.equal(report.skippedManagedCalls?.['method-spec'], 2);
    for (const e of project.edges.filter((x) => x.relation === 'calls')) {
      assert.equal(e.origin.source, 'rea');
      assert.ok((e.details.callSites ?? 0) >= 1);
      assert.match(e.details.mechanism ?? '', /^(call|callvirt|newobj)$/);
    }
  });

  it('uses only schema kinds and relations, with no dangling edges', () => {
    for (const n of project.nodes) assert.ok((NODE_KINDS as readonly string[]).includes(n.kind), n.kind);
    for (const e of project.edges) {
      assert.ok((RELATIONS as readonly string[]).includes(e.relation), e.relation);
      assert.ok(byId.has(e.source) && byId.has(e.target), e.id);
    }
    assert.equal(new Set(project.edges.map((e) => e.id)).size, project.edges.length);
    assert.deepEqual(report.unrecognizedNodeKinds, {});
    assert.equal(report.droppedEdgesDanglingEndpoint, 0);
  });

  it('reports .NET findings only, with REA coverage passed through', () => {
    assert.deepEqual(project.findings.map((f) => f.category), [...DOTNET_FINDING_CATEGORIES]);
    assert.deepEqual(project.findings.map((f) => [f.category, f.count]), [
      ['types', 6],
      ['methods', 10],
      ['native-imports', 3],
      ['external-apis', of('external-member').length],
    ]);
    assert.equal(project.analysis.coverage.status, 'partial');
    assert.deepEqual(project.analysis.omitted, ['managed-fields']);
  });

  it('works without the members inspection, and says calls are missing', () => {
    const { inspect_managed_members: _members, ...rest } = raw;
    const p = toStudioProject(rest, opts);
    assert.equal(p.edges.filter((e) => e.relation === 'calls').length, 0);
    assert.ok(p.analysis.limitations.some((l) => l.includes('calls between methods')));
  });

  it('rejects a bundle whose projection is missing or malformed', () => {
    assert.throws(() => toStudioProject({ project_managed_application_graph: { operation: 'other' } }, opts), ReaOutputError);
    assert.throws(() => toStudioProject({ project_managed_application_graph: null }, opts), ReaOutputError);
  });
});

describe('what REA 6.7 and later add for .NET', () => {
  interface Row { token: string; name: string; declaring_type?: string; parent_token?: string; signature?: { raw_sha256: string; generic_parameter_count: number | null } }
  interface Call { caller_token: string; target_kind: string; target_token: string; target_name: string | null; target_declaring_type?: string | null }
  interface Bundle {
    inspect_managed_members: { normalized_result: {
      methods: Row[]; member_refs: Row[]; call_edges: Call[]; user_strings: { state: string; literals: { token: string; value: string }[] } | null;
    } };
  }
  const load = (version: string) => JSON.parse(readFileSync(new URL(`tiny-dotnet.rea-${version}.json`, samples), 'utf8')) as Bundle;
  const changed = (change: (m: Bundle['inspect_managed_members']['normalized_result']) => void) => {
    const bundle = load('7.2.0');
    change(bundle.inspect_managed_members.normalized_result);
    return adaptReaResult(bundle, { reaVersion: '7.2.0' });
  };
  const outside = (p: StudioProject) => p.nodes.filter((n): n is ExternalMemberNode => n.kind === 'external-member');
  const targetsOf = (p: StudioProject, method: string) => {
    const from = p.nodes.find((n) => n.kind === 'managed-method' && n.label === method);
    assert.ok(from, method);
    return p.edges.filter((e) => e.source === from.id).map((e) => p.nodes.find((n) => n.id === e.target));
  };

  for (const version of ['6.7.0', '6.8.0', '7.2.0']) {
    it(`says which type each outside method belongs to (${version})`, () => {
      const { project: p, report: r } = adaptReaResult(load(version), { reaVersion: version });
      const write = outside(p).find((n) => n.name === 'WriteAllText');
      assert.deepEqual([write?.declaringType, write?.label], ['System.IO.File', 'System.IO.File.WriteAllText(string, string)']);
      assert.ok(outside(p).every((n) => typeof n.declaringType === 'string'));
      // Same name and same parameters, but another type: another node.
      const made = outside(p).filter((n) => n.name === '.ctor' && n.parameterTypes.length === 0).map((n) => n.declaringType);
      assert.deepEqual(made.sort(), ['System.Net.Http.HttpClient', 'System.Object']);
      // The two generic calls of an async method have names now.
      assert.deepEqual(r.skippedManagedCalls, {});
      for (const name of ['Start', 'AwaitUnsafeOnCompleted']) assert.ok(outside(p).some((n) => n.name === name && n.declaringType === 'System.Runtime.CompilerServices.AsyncTaskMethodBuilder`1'), name);
    });
  }

  it('says nothing about types in older output, where they aren’t', () => {
    assert.ok(outside(project).length > 0);
    assert.ok(outside(project).every((n) => !('declaringType' in n)));
    assert.equal(outside(project).find((n) => n.name === 'WriteAllText')?.label, 'WriteAllText(string, string)');
  });

  /**
   * REA lists a call into one of the program's own generic types as one to an outside member. In Windows' own MSBuild.exe
   * and ComSvcConfig.exe each of them has a parent in table 1b and the signature of the method itself. tiny-dotnet has
   * none, so this gives a recorded row the name, type and signature of the program's own NoteStore.Save.
   */
  const callingItsOwnSave = (change: { parent_token?: string; type?: string; signature?: string } = {}) => changed(({ call_edges, member_refs, methods }) => {
    const call = call_edges.find((c) => c.target_name === 'WriteAllText');
    const ref = member_refs.find((m) => m.token === call?.target_token);
    const save = methods.find((m) => m.name === 'Save');
    assert.ok(call && ref?.signature && save?.signature);
    if (change.type) save.declaring_type = change.type;
    Object.assign(call, { target_name: 'Save', target_declaring_type: save.declaring_type });
    Object.assign(ref, { name: 'Save', parent_token: change.parent_token ?? '0x1b000001', signature: { ...ref.signature, raw_sha256: change.signature ?? save.signature.raw_sha256 } });
  });

  it('leads a call into one of the program’s own generic types to its own method', () => {
    const { project: p, report: r } = callingItsOwnSave();
    assert.ok(targetsOf(p, 'TinyNotes.NoteStore.Save').some((n) => n?.kind === 'managed-method' && n.label === 'TinyNotes.NoteStore.Save'));
    assert.ok(!outside(p).some((n) => n.name === 'Save'));
    assert.deepEqual(r.skippedManagedCalls, {});
  });

  it('doesn’t take an outside method for the program’s own because of its name', () => {
    // Tokens that start with 01 are types of other programs, and another signature is another method.
    for (const change of [{ parent_token: '0x01000004' }, { signature: '0'.repeat(64) }]) {
      const { project: p } = callingItsOwnSave(change);
      assert.deepEqual(outside(p).filter((n) => n.name === 'Save').map((n) => n.declaringType), ['TinyNotes.NoteStore']);
      assert.ok(!targetsOf(p, 'TinyNotes.NoteStore.Save').some((n) => n?.kind === 'managed-method' && n.label === 'TinyNotes.NoteStore.Save'));
    }
    // A type inside another one is only called `Enumerator`, and so are those of .NET's own lists.
    const { project: p, report: r } = callingItsOwnSave({ type: 'Enumerator' });
    assert.ok(!outside(p).some((n) => n.name === 'Save'));
    assert.deepEqual(r.skippedManagedCalls, { 'own-or-outside': 1 });
  });

  it('doesn’t choose between two generic methods with the same name', () => {
    const { report: r } = changed(({ call_edges, methods }) => {
      const call = call_edges.find((c) => c.target_kind === 'method-spec');
      const [one, two] = methods.filter((m) => m.declaring_type === 'TinyNotes.NoteStore');
      assert.ok(call && one?.signature && two?.signature);
      for (const m of [one, two]) Object.assign(m, { name: 'Pick', signature: { ...m.signature, generic_parameter_count: 1 } });
      Object.assign(call, { target_name: 'Pick', target_declaring_type: 'TinyNotes.NoteStore' });
    });
    assert.deepEqual(r.skippedManagedCalls, { 'own-generic-overload': 1 });
  });

  it('finds addresses among the strings, from the method that loads them', () => {
    const { project: p, report: r } = adaptReaResult(load('7.2.0'), { reaVersion: '7.2.0' });
    const [address, ...more] = p.nodes.filter((n) => n.kind === 'endpoint' || n.kind === 'storage');
    assert.ok(address?.kind === 'endpoint' && more.length === 0);
    assert.deepEqual([address.value, address.endpointKind, address.mechanism, address.assessment?.verdict], ['https://api.example.com/notes', 'network', 'string-literal', 'plausible']);
    const [use, ...others] = p.edges.filter((e) => e.target === address.id);
    assert.ok(use && others.length === 0);
    assert.equal(p.nodes.find((n) => n.id === use.source)?.label, 'TinyNotes.Program.Main');
    // Labelled the way strings of native programs are.
    assert.equal(use.relation, 'calls');
    assert.equal(use.origin.source === 'studio-heuristic' && use.origin.heuristic, 'native-string-reference');
    // REA is sure the string is there; what it's for is our guess.
    assert.deepEqual([use.evidence.state, use.evidence.confidence], ['inferred', 'medium']);
    assert.deepEqual(address.evidence.map((e) => [e.state, e.confidence]), [['observed', 'exact'], ['inferred', 'medium']]);
    assert.equal(r.heuristicEdges['native-string-reference'], 1);
    assert.deepEqual(p.findings.map((f) => f.category), [...DOTNET_FINDING_CATEGORIES, ...DOTNET_STRING_FINDING_CATEGORIES]);
    assert.deepEqual(p.findings.slice(-2).map((f) => [f.category, f.status, f.count]), [['endpoints', 'found', 1], ['storage', 'not-found', 0]]);
  });

  it('finds registry paths and data files, and leaves a string no method loads without a link', () => {
    const { project: p } = changed(({ user_strings }) => {
      const strings = user_strings!.literals;
      strings.find((s) => s.value === 'https://api.example.com/notes')!.value = 'Software\\TinyNotes';
      strings.push({ token: '0x70ffffff', value: 'notes.db' });
      // Libraries, not files.
      strings.push({ token: '0x70fffffe', value: 'Newtonsoft.Json' }, { token: '0x70fffffd', value: 'System.Xml' });
    });
    const kept = p.nodes.flatMap((n) => (n.kind === 'storage' ? [[n.storageKind, n.name, p.edges.filter((e) => e.target === n.id).map((e) => e.relation)]] : []));
    assert.deepEqual(kept, [['registry', 'Software\\TinyNotes', ['persists_to']], ['file', 'notes.db', []]]);
  });

  it('tells no strings read apart from none found, and says when they are incomplete', () => {
    const categories = (p: StudioProject) => p.findings.map((f) => f.category);
    assert.deepEqual(categories(changed((m) => { m.user_strings = null; }).project), [...DOTNET_FINDING_CATEGORIES]);
    const partial = changed((m) => { m.user_strings!.state = 'partial'; }).project;
    assert.ok(partial.analysis.limitations.some((l) => l.includes('only part of the program’s strings')));
  });
});
