// A map of a .NET program from its own tables and code, in the browser and without REA. The program says nearly all of it
// itself: its classes, its methods, and for each method what it calls. Nothing is run.
import type { StudioNode, StudioProject } from '@rea-studio/schema';
import { assessEndpoints } from '../heuristics.js';
import { isTellingString, STRING_LIMITATION, stringNode, stringUse } from '../program-strings.js';
import { Clr, T, type Token } from './clr.js';
import { Pe } from './pe.js';
import { aboutFrom, Draft, found, seenBy, type LookedAt } from './program.js';

/** More than any program on hand has. A map of that many tells nobody anything. */
const MOST = { types: 12_000, methods: 40_000, fields: 200, calls: 400_000 };
const CONVENTION: Record<number, string> = { 0x100: 'winapi', 0x200: 'cdecl', 0x300: 'stdcall', 0x400: 'thiscall', 0x500: 'fastcall' };
const LETTERS: Record<number, string> = { 2: 'ansi', 4: 'unicode', 6: 'auto' };
const PLAIN_BASE = new Set(['System.Object', 'System.ValueType', 'System.Enum', 'System.MulticastDelegate', 'System.Attribute', 'System.Exception', 'System.EventArgs']);
/** What comes with .NET, or with Windows for .NET. */
const IS_DOTNET = /^(?:mscorlib|netstandard|System(?:\..+)?|Microsoft\.(?:CSharp|VisualBasic(?:\..+)?|Win32\..+|JScript)|WindowsBase|Presentation(?:Core|Framework)(?:\..+)?|PresentationUI|UIAutomation\w+|ReachFramework|Accessibility|WindowsFormsIntegration|Windows(?:\..+)?)$/u;
/** Tools that come with .NET's own kits. What other tools write, such as a client for a server's API, is worth knowing about. */
const BY_A_TOOL = /^(?:Microsoft\.(?:UI|Windows|Interop|Extensions|VisualStudio|VisualBasic|CodeAnalysis|Maui|AspNetCore|NET)\b|Presentation|System\.|cswinrt|Avalonia|XamlCompiler)/iu;
const isMadeUp = (name: string) => name.startsWith('<');

/** Null when it isn't a .NET program, or keeps no code of its own. */
export function lookAtDotnet(bytes: Uint8Array, app: LookedAt): StudioProject | null {
  const pe = Pe.open(bytes);
  const clr = pe && Clr.open(pe);
  if (!pe || !clr || !clr.rows(T.TypeDef)) return null;
  const d = new Draft(app);
  const seen = { evidence: [d.seen], origin: seenBy('The program’s own tables say so.') };

  /** Classes that the tools for windows and settings wrote. A person wrote none of them, and most programs have some. */
  const written = new Set<number>();
  const generators = new Map<number, boolean>();
  for (let i = 1; i <= Math.min(clr.rows(T.CustomAttribute), 200_000); i++) {
    const of = clr.ref(T.CustomAttribute, i, 0);
    if (of.table !== T.TypeDef) continue;
    const made = clr.ref(T.CustomAttribute, i, 1);
    if (made.table !== T.MemberRef) continue;
    let says = generators.get(made.row);
    if (says === undefined) generators.set(made.row, says = clr.typeName(clr.ref(T.MemberRef, made.row, 0)) === 'System.CodeDom.Compiler.GeneratedCodeAttribute');
    if (says && BY_A_TOOL.test(clr.attributeText(clr.cell(T.CustomAttribute, i, 2)) ?? '')) written.add(of.row);
  }

  // --- classes and methods
  const methods = Math.min(clr.rows(T.MethodDef), MOST.methods);
  const types = Math.min(clr.rows(T.TypeDef), MOST.types);
  const typeOf = new Array<number>(clr.rows(T.MethodDef) + 1).fill(0);
  const typeNames: string[] = [];
  const range = (type: number, column: number, table: number): [from: number, to: number] => [clr.cell(T.TypeDef, type, column), type < clr.rows(T.TypeDef) ? clr.cell(T.TypeDef, type + 1, column) : clr.rows(table) + 1];
  const typeId = (r: number) => `type:${r}`;
  const methodId = (r: number) => `method:${r}`;
  for (let t = 1; t <= clr.rows(T.TypeDef); t++) {
    const fullName = typeNames[t] = clr.typeName({ table: T.TypeDef, row: t }) ?? `type ${t}`;
    const [firstMethod, endMethod] = range(t, 5, T.MethodDef);
    for (let m = firstMethod; m < endMethod && m < typeOf.length; m++) typeOf[m] = t;
    if (t > types) continue;
    const [firstField, endField] = range(t, 4, T.Field);
    const base = clr.typeName(clr.ref(T.TypeDef, t, 3));
    const fields: string[] = [];
    for (let f = firstField; f < endField && fields.length < MOST.fields; f++) fields.push(clr.text(T.Field, f, 1));
    d.nodes.push({
      ...seen, id: typeId(t), kind: 'managed-type', label: fullName, fullName, namespace: clr.text(T.TypeDef, t, 2), name: clr.text(T.TypeDef, t, 1), compilerGenerated: written.has(t) || isMadeUp(clr.text(T.TypeDef, t, 1)) || isMadeUp(fullName.split('/').at(-1)!), fields,
      ...(base && !PLAIN_BASE.has(base) ? { extends: base } : {}),
    });
    d.link('assembly', 'contains', typeId(t), 'The class is in the program.');
  }
  const starts = clr.entry.table === T.MethodDef ? clr.entry.row : 0;
  // What a library is for: public methods of public classes. In a program with a start, nobody else calls them.
  const isPublic = (t: number) => (clr.cell(T.TypeDef, t, 0) & 7) === 1;
  const isOffered = (m: number) => !starts && typeOf[m]! > 0 && isPublic(typeOf[m]!) && (clr.cell(T.MethodDef, m, 2) & 7) === 6;
  // Thousands of methods can share one long body in a file made to be hard to read, so what's kept is counted as it comes.
  let kept = 0;
  const codes = Array.from({ length: methods }, (_, i) => { if (kept > MOST.calls) return null; try { const code = clr.code(i + 1); kept += code ? code.calls.length + code.texts.length : 0; return code; } catch { return null; } });
  /** A method declared here and written elsewhere, in a file that isn't .NET. */
  const native = new Map<number, number>();
  for (let i = 1; i <= clr.rows(T.ImplMap); i++) { const of = clr.ref(T.ImplMap, i, 1); if (of.table === T.MethodDef) native.set(of.row, i); }
  for (let m = 1; m <= methods; m++) {
    const [name, type] = [clr.text(T.MethodDef, m, 3), typeNames[typeOf[m]!] ?? ''];
    d.nodes.push({ ...seen, id: methodId(m), kind: 'managed-method', label: `${type}.${name}`, declaringType: type, name, ilSize: codes[m - 1]?.size ?? (native.has(m) ? 0 : null), pinvoke: native.has(m), entryPoint: m === starts, ...(isOffered(m) ? { exported: true } : {}) });
    if (typeOf[m] && typeOf[m]! <= types) d.link(typeId(typeOf[m]!), 'contains', methodId(m), 'The method is in the class.');
  }
  const imported = new Set<string>();
  for (const [m, i] of native) {
    if (m > methods) continue;
    const [flags, scope, name] = [clr.cell(T.ImplMap, i, 0), clr.text(T.ModuleRef, clr.cell(T.ImplMap, i, 3), 0), clr.text(T.ImplMap, i, 2) || clr.text(T.MethodDef, m, 3)];
    const library = /\.\w{2,5}$/u.test(scope) || !scope ? scope : `${scope}.dll`;
    const id = `native:${library}!${name}`;
    if (!imported.has(id) && imported.add(id)) d.nodes.push({ ...seen, id, kind: 'native-import', label: `${library}!${name}`, library, entryPoint: name, managedName: clr.text(T.MethodDef, m, 3), callingConvention: CONVENTION[flags & 0x700] ?? null, charSet: LETTERS[flags & 6] ?? 'not-specified' });
    d.link(methodId(m), 'imports', id, 'The method is declared as a call into that file.');
  }

  // --- what the code of each method calls, and the texts it loads
  const outside = new Map<string, string>();
  const externalFor = (type: string | null, name: string, signature: number, library: string | null): string => {
    const { takes, gives } = clr.signature(signature);
    const key = `${type ?? '?'}.${name}(${takes.join(', ')})`;
    const known = outside.get(key);
    if (known) return known;
    const id = `library:${key}`;
    outside.set(key, id);
    d.nodes.push({ ...seen, id, kind: 'external-member', label: key, declaringType: type, name, parameterTypes: takes, returnType: gives, ...(library && !IS_DOTNET.test(library) ? { library } : {}) });
    return id;
  };
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
  /** The program's own method with this name and signature in one of its classes: `Repository<Note>.Save` is one of `Repository<T>`. */
  const ownMethod = (type: number, name: string, signature: number): number | null => {
    const [from, to] = range(type, 5, T.MethodDef);
    const want = clr.blob(signature);
    for (let m = from; m < to; m++) if (clr.text(T.MethodDef, m, 3) === name && same(clr.blob(clr.cell(T.MethodDef, m, 4)), want)) return m;
    return null;
  };
  const targets = new Map<string, string | null>();
  const resolve = (t: Token, depth = 0): string | null => {
    const key = `${t.table}:${t.row}`;
    const known = targets.get(key);
    if (known !== undefined || depth > 3) return known ?? null;
    let id: string | null = null;
    if (t.table === T.MethodDef) id = t.row >= 1 && t.row <= methods ? methodId(t.row) : null;
    else if (t.table === T.MethodSpec) id = resolve(clr.ref(T.MethodSpec, t.row, 0), depth + 1);
    else if (t.table === T.MemberRef && t.row <= clr.rows(T.MemberRef)) {
      const [parent, name, signature] = [clr.ref(T.MemberRef, t.row, 0), clr.text(T.MemberRef, t.row, 1), clr.cell(T.MemberRef, t.row, 2)];
      if (parent.table === T.MethodDef) id = resolve(parent, depth + 1);
      else {
        const of = parent.table === T.TypeSpec ? clr.genericOf(parent.row) : parent;
        const own = of?.table === T.TypeDef ? ownMethod(of.row, name, signature) : null;
        // The methods of an array have no class of their own.
        id = own !== null ? (own <= methods ? methodId(own) : null) : of?.table === T.TypeDef ? null : externalFor(of && clr.typeName(of), name, signature, of && clr.assemblyOf(of));
      }
    }
    targets.set(key, id);
    return id;
  };
  const nameOf = (t: Token | undefined, depth = 0): string | null => (!t || depth > 2 ? null : t.table === T.MethodDef ? clr.text(t.table, t.row, 3) : t.table === T.MemberRef ? clr.text(t.table, t.row, 1) : t.table === T.MethodSpec ? nameOf(clr.ref(t.table, t.row, 0), depth + 1) : null);
  const names = new Map<string, ReturnType<typeof stringNode>>();
  let calls = 0;
  for (let m = 1; m <= methods; m++) {
    const code = codes[m - 1];
    for (const [i, { how, target }] of (code?.calls ?? []).entries()) {
      if (++calls > MOST.calls) break;
      const to = resolve(target);
      if (!to || to === methodId(m)) continue;
      // `save.Click += Save_Click` takes the method's address, makes a delegate of it and hands that to `add_Click`.
      const event = how === 'ldftn' && code!.calls[i + 1]?.how === 'newobj' ? /^(?:.*\.)?add_(.+)$/u.exec(nameOf(code!.calls[i + 2]?.target) ?? '')?.[1] : undefined;
      d.link(methodId(m), 'calls', to, how === 'ldftn' ? `The method hands this one over${event ? ` for the event ${event}` : ''}, to be called later.` : 'The method’s code calls it.', { callSites: 1, mechanism: how, ...(event ? { event } : {}) });
    }
    for (const at of new Set(code?.texts ?? [])) {
      const value = clr.userString(at);
      if (!isTellingString(value)) continue;
      const node = names.get(value) ?? stringNode(`text:${value}`, value, d.seen);
      if (!names.has(value)) { names.set(value, node); d.nodes.push(node); }
      const use = stringUse(methodId(m), node, d.seen, 'The method loads this text.');
      if (!d.edges.has(use.id)) d.edges.set(use.id, use);
    }
  }

  assessEndpoints(d.nodes);

  // --- the program itself
  const assembly = clr.rows(T.Assembly) ? 1 : 0;
  const said = new Map<string, string>();
  for (let i = 1; assembly && i <= Math.min(clr.rows(T.CustomAttribute), 200_000); i++) {
    if (clr.ref(T.CustomAttribute, i, 0).table !== T.Assembly) continue;
    const made = clr.ref(T.CustomAttribute, i, 1);
    const type = made.table === T.MemberRef ? clr.typeName(clr.ref(T.MemberRef, made.row, 0)) : null;
    const name = type && /^System\.(?:Reflection\.Assembly|Runtime\.Versioning\.)(Title|Product|Description|Company|TargetFramework)Attribute$/u.exec(type)?.[1];
    if (name && !said.has(name)) said.set(name, clr.attributeText(clr.cell(T.CustomAttribute, i, 2)) ?? '');
  }
  const version = (table: number, r: number, from: number) => [0, 1, 2, 3].map((x) => clr.cell(table, r, from + x)).join('.');
  const name = (assembly && clr.text(T.Assembly, 1, 7)) || app.name.replace(/\.(?:exe|dll)$/iu, '');
  const references = Array.from({ length: Math.min(clr.rows(T.AssemblyRef), 2_000) }, (_, i) => ({ name: clr.text(T.AssemblyRef, i + 1, 6), version: version(T.AssemblyRef, i + 1, 0) }));
  const entry = starts && starts <= methods ? `${typeNames[typeOf[starts]!] ?? ''}.${clr.text(T.MethodDef, starts, 3)}` : null;
  const program: StudioNode = {
    ...seen, id: 'assembly', kind: 'assembly', label: name, name, version: assembly ? version(T.Assembly, 1, 1) : null, moduleName: clr.text(T.Module, 1, 1) || app.name, mvid: clr.guid(clr.cell(T.Module, 1, 2)),
    architecture: pe.machine === 0x14c ? (clr.flags & 1 && !(clr.flags & 2) ? 'anycpu' : 'x86') : pe.machine === 0x8664 ? 'x64' : pe.machine === 0xaa64 ? 'arm64' : null,
    runtimeVersion: clr.version, framework: frameworkOf(said.get('TargetFramework'), references), ilOnly: (clr.flags & 1) !== 0, entryPoint: entry, references,
    resources: Array.from({ length: Math.min(clr.rows(T.ManifestResource), 2_000) }, (_, i) => { const embedded = clr.ref(T.ManifestResource, i + 1, 3).row === 0; return { name: clr.text(T.ManifestResource, i + 1, 2), bytes: embedded ? clr.resourceSize(clr.cell(T.ManifestResource, i + 1, 0)) : null, embedded }; }),
  };
  d.nodes.unshift(program);

  const truncated = clr.rows(T.TypeDef) > types || clr.rows(T.MethodDef) > methods || calls > MOST.calls || kept > MOST.calls;
  const coverage = truncated ? 'partial' : 'complete';
  const all = <K extends StudioNode['kind']>(kind: K) => d.nodes.filter((n): n is Extract<StudioNode, { kind: K }> => n.kind === kind);
  const [made, imports, texts] = [all('managed-type').filter((t) => t.compilerGenerated).length, all('native-import'), all('storage').length];
  return d.project({
    target: { name, version: program.version, format: 'pe', appKind: 'dotnet', about: aboutFrom({ product: said.get('Title') && said.get('Title') !== name ? said.get('Title') : said.get('Product'), description: said.get('Description'), author: said.get('Company') }, name) },
    limitations: ['REA had no part in this map. This site read the program’s own tables and the code of its methods.', 'A call says that the code can get there, not that it does. Code that’s put together while the program runs, or loaded by name, stays out of sight.', STRING_LIMITATION.replace('REA-reported', 'reported')],
    truncated,
    findings: [
      found('types', all('managed-type').length, coverage, made ? [`${made} have compiler-style names (Studio name-pattern heuristic)`] : []),
      found('methods', all('managed-method').length, coverage, native.size ? [`${native.size} declared as calls into native code (P/Invoke)`] : []),
      found('native-imports', imports.length, coverage, [`Libraries: ${[...new Set(imports.map((i) => i.library))].join(', ')}`]),
      found('external-apis', all('external-member').length, coverage, ['Methods outside the app that its code calls.']),
      found('endpoints', all('endpoint').length, coverage, ['URLs found as strings in the program']),
      found('storage', texts, coverage, ['Registry paths and data-file names found as strings']),
    ],
  });
}

/** `.NETCoreApp,Version=v8.0` → `.NET 8.0`. Older programs don't say, but the library they were built with does. */
function frameworkOf(said: string | undefined, references: { name: string; version: string }[]): string | null {
  const [, kind, version] = /^(\.NET\w+),Version=v([\d.]+)/u.exec(said ?? '') ?? [];
  if (kind && version) return kind === '.NETFramework' ? `.NET Framework ${version}` : kind === '.NETStandard' ? `.NET Standard ${version}` : `.NET ${Number(version.split('.')[0]) >= 5 ? '' : 'Core '}${version}`;
  const core = references.find((r) => r.name === 'mscorlib');
  return core ? `.NET Framework ${core.version.startsWith('4') ? '4' : core.version.startsWith('2') ? '2.0' : '1.1'}` : null;
}
