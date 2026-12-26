// A map of an Android app from its APK alone, in the browser and without REA: what its manifest declares, and what the
// code behind each of those parts leads to. The app is unpacked in memory and never run.
import type { AndroidComponentNode, Evidence, ManagedTypeNode, StudioNode, StudioProject } from '@rea-studio/schema';
import { manifestComponents, permissionLimits } from '../android-manifest.js';
import { assessEndpoint } from '../heuristics.js';
import { asksAList, featureOf, featureOfField, featureOfText, isPhonesOwn, LOGGED_BY_LIBRARIES } from './android-features.js';
import { isEverywhere, libraryOf } from './android-libraries.js';
import { codeInside } from './android-inside.js';
import { BundleResources, readBundleXml } from './bundle.js';
import { DexApp, isCompanion, type Known, type Spot, type Watch, writtenIn } from './dex-app.js';
import { Dex, FLAG } from './dex.js';
import { Draft, found, seenBy, type LookedAt } from './program.js';
import { everyElement, readXml, Resources, VALUE, written, type Table, type Xml } from './resources.js';
import { Zip, type Source } from './zip.js';

const MB = 1024 * 1024;
/** What a map can hold and still be read by a person, and what a browser can hold in memory. */
const MOST = { dex: 100, dexBytes: 400 * MB, functions: 6_000, ownFunctions: 5_000, types: 3_000, addresses: 600, libraries: 200, marked: 60_000, callers: 40, listed: 4_000, together: 60, parts: 60, partBytes: 1_024 * MB, libraryUses: 40, libraryAddresses: 20 };

/** An address that somebody could go to: `https://images` is only the start of one. */
const WEB = /^(?:https?|wss?):\/\/(?:[^\s/?#]*\w\.\w|localhost\b|\[)/iu;
const TABLE = /^\s*CREATE\s+(?:VIRTUAL\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"'[]?([\w$.]+)/iu;
const STARTS = /^(?:startActivity\w*|startActivities|startService|startForegroundService|bindService|sendBroadcast\w*|sendOrderedBroadcast\w*|launch|getActivity|getActivities|getService|getForegroundService|getBroadcast)$/u;
const VERB = /^(?:retrofit2|retrofit)\.http\.(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)$/u;

export { writtenIn };
/** Small functions that only let one class get at another's: they call what they're named after, right away. */
const ACCESSOR = /^access\$|^-\$\$Nest\$|^\$r8\$lambda\$/u;
/** The function that a made-up one was written in: `lambda$onCreate$0` and `onCreate$lambda$0` are pieces of `onCreate`. */
function madeFrom(name: string): string | null {
  const from = /^lambda\$(.+?)\$\d+(?:\$[\w$-]+)?$/u.exec(name)?.[1] ?? /^(.+?)\$lambda[$-]\d/u.exec(name)?.[1] ?? /^access\$([a-z]\w*)$/iu.exec(name)?.[1] ?? /^(.+)\$(?:default|suspendImpl)$/u.exec(name)?.[1] ?? /^-\$\$Nest\$s?m(\w+)$/u.exec(name)?.[1];
  return from === undefined ? null : from === 'new' ? '<init>' : from === 'static' ? '<clinit>' : from;
}
/** What has to happen before the code of something that waits runs, by what it is and which of its functions that is. */
function waitsFor(kinds: readonly string[], name: string): string | null {
  const is = (kind: string) => kinds.includes(kind);
  if (name === 'onClick') return is('android.view.View$OnClickListener') ? 'tap' : is('android.content.DialogInterface$OnClickListener') ? 'choice' : 'later';
  if (/^on(?:Item|MenuItem|OptionsItem|Options)(?:Click|Selected)$/u.test(name)) return 'choice';
  if (name === 'onLongClick' || name === 'onItemLongClick') return 'long press';
  if (name === 'onPreferenceClick') return 'tap';
  if (name === 'onCheckedChanged' || name === 'onPreferenceChange') return 'switch';
  if (name === 'onTouch') return 'touch';
  if ((name === 'run' && is('java.lang.Runnable')) || (name === 'call' && is('java.util.concurrent.Callable')) || name === 'invokeSuspend' || name === 'doInBackground') return 'later';
  return /^on[A-Z]/u.test(name) && kinds.some((k) => /(?:Listener|Callbacks?|Observer|Receiver)$/u.test(k)) ? 'later' : null;
}
const isCut = (name: string) => { const last = name.slice(name.lastIndexOf('.') + 1); return !name.includes('.') || /^[a-z]{1,2}\d?(?:\$|$)/iu.test(last) || /^X\.\w{3,4}(?:\$|$)/u.test(name); };
const dotted = (name: string) => name.replaceAll('$', '.');

/** Null when it isn't an Android app, or holds no code. */
export async function lookAtAndroid(source: Source, app: LookedAt): Promise<StudioProject | null> {
  const outer = await Zip.open(source).then((z) => z && inOnePiece(z));
  if (!outer) return null;
  // What developers send to Google Play keeps the same things in other places, and the manifest in another format.
  const cameIn = outer.parts;
  const isBundle = outer.files.has('base/manifest/AndroidManifest.xml');
  const zip = isBundle ? outer.within((name) => /^base\/(?:manifest|dex|root)\/(.+)$/u.exec(name)?.[1] ?? /^base\/((?:assets|lib|res|resources\.pb).*)$/u.exec(name)?.[1] ?? null) : outer;
  const packed = await zip.read('AndroidManifest.xml', 16 * MB);
  const manifest = packed && (isBundle ? readBundleXml(packed) : readXml(packed));
  if (!manifest || manifest.name !== 'manifest') return null;
  const table: Table | null = await zip.read(isBundle ? 'resources.pb' : 'resources.arsc', 200 * MB).then((b) => b && (isBundle ? BundleResources : Resources).open(b));
  const files = [...zip.files.keys()];
  const dexes: Dex[] = [];
  let size = 0;
  const lists = files.filter((n) => /^(?:[^/]+\.apk\/)?classes\d*\.dex$/u.test(n)).sort((a, b) => a.length - b.length || a.localeCompare(b, 'en', { numeric: true }));
  /** Where the ones that were read start. In a file made to be hard to read, a hundred names can stand for the same bytes. */
  const taken = new Set<string>();
  for (const name of lists.slice(0, MOST.dex)) {
    const { at, source: from } = zip.files.get(name)!;
    const place = `${from ? name.split('/')[0]! : ''}:${at}`;
    if (taken.has(place)) continue;
    taken.add(place);
    const bytes = size > MOST.dexBytes ? null : await zip.read(name, MOST.dexBytes - size);
    if (bytes) { size += bytes.length; dexes.push(...Dex.all(bytes)); }
  }
  if (!dexes.length) return null;

  // --- what the manifest says
  const said = (e: Xml | undefined, name: string) => written(e?.attributes.get(name), table);
  const elements = [...everyElement(manifest)];
  const one = (name: string) => manifest.children.find((e) => e.name === name);
  const [application, sdk] = [one('application'), one('uses-sdk')];
  const id = said(manifest, 'package') ?? app.name.replace(/\.a(?:pk|ab)$/iu, '');
  const full = (name: string) => (name.startsWith('.') ? `${id}${name}` : name.includes('.') ? name : `${id}.${name}`);
  const text = asText(manifest, table);
  const components = manifestComponents(text, id, { apart: true });
  // A feature that came as a part of its own can bring screens and ask for things in a manifest of its own.
  for (const name of files.filter((n) => /^[^/]+\.apk\/AndroidManifest\.xml$/u.test(n))) {
    const more = await zip.read(name, 16 * MB).then((b) => b && readXml(b));
    if (!more) continue;
    for (const c of manifestComponents(asText(more, table), id, { apart: true })) if (!components.some((x) => x.className === c.className)) components.push(c);
    elements.push(...[...everyElement(more)].filter((e) => e.name.startsWith('uses-permission')));
  }
  const titles = new Map<string, string>();
  const label = said(application, 'label');
  for (const e of elements) {
    const [name, title] = [said(e, 'name'), said(e, 'label')];
    if (/^(?:activity|activity-alias|service|receiver)$/u.test(e.name) && name && title && title !== label && !title.startsWith('@')) titles.set(full(name), title.replace(/\s+/gu, ' ').trim().slice(0, 80));
  }

  // --- whose the classes are
  const self = libraryOf(`${id}.X`);
  const library = (name: string) => { const l = libraryOf(name); return l === self ? null : l; };
  const code = new DexApp(dexes, (name) => library(name) !== null, isPhonesOwn);
  const roots = new Set([`${id}.`]);
  const above = (name: string) => { const parts = name.split('.').slice(0, -1); return parts.length > 1 ? `${parts.slice(0, 3).join('.')}.` : null; };
  for (const c of components) if (library(c.className) === null && !isCut(c.className)) { const root = above(c.className); if (root) roots.add(root); }
  const isOwn = (name: string) => [...roots].some((r) => name.startsWith(r));

  // --- what the code does
  interface Finding { at: Spot; id: string; make: () => StudioNode; relation: 'calls' | 'persists_to' | 'exposes' | 'loads' | 'references'; basis: string; mechanism: string; /** Where the phone keeps a list, such as the contacts: naming it isn't reading it yet. */ isPlace?: true }
  const findings: Finding[] = [];
  /** Functions that ask one of the phone's lists for something, and ones that came with a library. */
  const [asking, brought] = [new Set<number>(), new Set<number>()];
  const d = new Draft(app);
  const seen = { evidence: [d.seen], origin: seenBy('Read from the app’s own files.') };
  const typeOf = (known: Known | undefined) => (known && (known.is === 'class' || known.is === 'made' || known.is === 'one') ? known.type : -1);
  const textOf = (known: Known | undefined) => (known?.is === 'text' ? known.text : null);
  const store = (at: Spot, kind: string, name: string | null, call: string) => {
    if (name !== null && (name === '' || name.length > 200)) return;
    // Two databases whose names weren't read aren't one.
    const key = `storage:${kind}:${name ?? `?:${dotted(writtenIn(code.types[code.typeOf[at.fn]!]!))}`}`;
    findings.push({ at, id: key, relation: 'persists_to', basis: 'The function opens it by this name.', mechanism: call,
      make: () => ({ ...seen, id: key, kind: 'storage', label: name ?? '(name not read)', storageKind: kind, name, mechanism: `call:${call}` }) });
  };
  const address = (at: Spot, written: string, mechanism: string) => {
    const value = written.trim();
    const assessment = assessEndpoint({ value, mechanism });
    if (assessment.verdict === 'unlikely' || value.length > 500) return;
    findings.push({ at, id: `address:${value}`, relation: mechanism === 'call:WebView.loadUrl' ? 'loads' : 'calls', basis: 'The function names this address.', mechanism,
      make: () => ({ ...seen, id: `address:${value}`, kind: 'endpoint', label: value, endpointKind: /^[A-Z]+ \//u.test(value) ? 'route' : 'network', value, mechanism, assessment }) });
  };
  const feature = (at: Spot, is: string, owner: string, name: string, isPlace = false) => {
    const key = `use:${owner}.${name}`;
    findings.push({ at, id: key, relation: 'calls', basis: isPlace ? 'The function’s code uses it.' : 'The function’s code calls it.', mechanism: isPlace ? 'address' : 'invoke', ...(isPlace ? { isPlace } : {}), make: () => ({ ...seen, id: key, kind: 'external-member', label: `${dotted(owner)}.${name}`, declaringType: dotted(owner), name, parameterTypes: [], returnType: null, feature: is }) });
  };
  const bridges: { at: Spot; name: string; type: number }[] = [];
  const opens: { at: Spot; type: number; isName: boolean }[] = [];
  /** Functions that start listening for events, the events and requests that functions name, and databases named by whoever makes them. */
  const listening = new Set<number>();
  const [events, asked, namedLater] = [[] as { at: Spot; action: string }[], [] as { at: Spot; action: string }[], [] as { at: Spot; nth: number }[]];
  const tables: { at: Spot; name: string }[] = [];
  const libraries: { at: Spot; name: string }[] = [];
  /** Which functions call into which library that came along, for the libraries that say something about an app. */
  const callers = new Map<string, Map<number, Spot>>();
  const [whose, tells] = [new Map<string, string | null>(), new Map<string, boolean>()];
  /** The library of a class in the app, when it's one that's worth a line. */
  const tellingLibrary = (className: string): string | null => {
    let is = whose.get(className);
    if (is === undefined) { is = code.isLibrary(className) ? libraryOf(className) : null; if (is !== null && (is === self || isEverywhere(is))) is = null; whose.set(className, is); }
    return is;
  };
  /** What the code in classes named like each library's uses of the phone, and which addresses it names. */
  const borrowed = new Map<string, { uses: Map<string, { is: string; owner: string; name: string; by: Set<string> }>; addresses: Set<string> }>();
  /** The parts whose class is in the app. A manifest may also name ones that a download brings later. */
  const parts = new Map(components.map((c) => [code.type(c.className), c] as const).filter(([type]) => type >= 0));
  // Nothing opens or starts a data provider: apps ask it things.
  const opened = (at: Spot, type: number, isName = false) => { if (parts.has(type) && parts.get(type)!.componentType !== 'provider') opens.push({ at, type, isName }); };
  const named = (at: Spot, name: string | null, isName = false) => { if (name) opened(at, code.type(full(name)), isName); };
  const watches: Watch[] = [
    { name: 'getSharedPreferences', takes: /\(java\.lang\.String,int\)$/u, take: (a, at) => store(at, 'shared-preferences', textOf(a[1]), 'getSharedPreferences') },
    { name: 'getDefaultSharedPreferences', take: (_, at) => store(at, 'shared-preferences', `${id}_preferences`, 'getDefaultSharedPreferences') },
    { name: 'openOrCreateDatabase', takes: /\(java\.lang\.String,int,/u, take: (a, at) => store(at, 'sqlite', textOf(a[1]), 'openOrCreateDatabase') },
    { name: '<init>', takes: /^android\.database\.sqlite\.SQLiteOpenHelper\(/u, take: (a, at) => { const from = a[2]; if (from?.is === 'one' && from.given !== undefined && code.name(at.fn) === '<init>') namedLater.push({ at, nth: from.given }); else store(at, 'sqlite', textOf(from), 'SQLiteOpenHelper'); } },
    { name: 'databaseBuilder', takes: /\(android\.content\.Context,java\.lang\.Class,java\.lang\.String\)$/u, take: (a, at) => store(at, 'sqlite', textOf(a[2]), 'Room.databaseBuilder') },
    { name: 'openFileOutput', take: (a, at) => store(at, 'file', textOf(a[1]), 'openFileOutput') },
    { name: 'openFileInput', take: (a, at) => store(at, 'file', textOf(a[1]), 'openFileInput') },
    { name: 'addJavascriptInterface', takes: /\(java\.lang\.Object,java\.lang\.String\)$/u, take: (a, at) => { const name = textOf(a[2]); if (name) bridges.push({ at, name, type: typeOf(a[1]) }); } },
    { name: 'loadUrl', takes: /^android\.webkit\.WebView\(java\.lang\.String/u, take: (a, at) => { const url = textOf(a[1]); if (url) page(at, url); } },
    { name: '<init>', takes: /^android\.content\.(?:Intent|ComponentName)\((?:.*,)?java\.lang\.Class\)$/u, take: (a, at, outside) => opened(at, typeOf(a.find((x) => x?.is === 'class')), outside.endsWith('ComponentName')) },
    { name: '<init>', takes: /^android\.content\.Intent\(java\.lang\.String(?:,android\.net\.Uri)?\)$/u, take: (a, at) => { const action = textOf(a[1]); if (action) asked.push({ at, action }); } },
    { name: 'setAction', takes: /^android\.content\.Intent\(/u, take: (a, at) => { const action = textOf(a[1]); if (action) asked.push({ at, action }); } },
    { name: '<init>', takes: /^android\.content\.IntentFilter\(java\.lang\.String/u, take: (a, at) => { const action = textOf(a[1]); if (action) events.push({ at, action }); } },
    { name: 'addAction', takes: /^android\.content\.IntentFilter\(java\.lang\.String\)$/u, take: (a, at) => { const action = textOf(a[1]); if (action) events.push({ at, action }); } },
    { name: 'registerReceiver', takes: /^android\.(?:content\.Context\w*|app\.\w+)\(/u, take: (_, at) => { listening.add(at.fn); } },
    { name: 'registerReceiver', takes: /^androidx\.core\.content\.ContextCompat\(/u, take: (_, at) => { listening.add(at.fn); } },
    { name: 'setClass', takes: /^android\.content\.Intent\(/u, take: (a, at) => opened(at, typeOf(a[2])) },
    { name: 'setClassName', takes: /^android\.content\.Intent\(/u, take: (a, at) => named(at, textOf(a[2])) },
    { name: '<init>', takes: /^android\.content\.ComponentName\(.*,java\.lang\.String\)$/u, take: (a, at) => named(at, textOf(a[2]), true) },
    { name: 'loadLibrary', takes: /^java\.lang\.System\(/u, take: (a, at) => { const name = textOf(a[0]); if (name) libraries.push({ at, name }); } },
    { name: '<init>', takes: /^java\.net\.(?:Socket|InetSocketAddress)\(java\.lang\.String,int\)$/u, take: (a, at) => { const [host, port] = [textOf(a[1]), a[2]]; if (host && /^[\w-]+(?:\.[\w-]+)+$/u.test(host)) address(at, `tcp://${host}${port?.is === 'number' ? `:${port.number}` : ''}`, 'call:Socket'); } },
  ];
  const page = (at: Spot, url: string) => {
    const asset = /^(?:file:\/\/\/android_asset\/|https:\/\/appassets\.androidplatform\.net\/assets\/)([^?#]+)/u.exec(url)?.[1];
    if (!asset) { address(at, url, 'call:WebView.loadUrl'); return; }
    const path = `assets/${asset}`;
    findings.push({ at, id: `file:${path}`, relation: 'loads', basis: 'The function shows it in a web view.', mechanism: 'WebView.loadUrl', make: () => ({ ...seen, id: `file:${path}`, kind: 'file', label: path, path, fileKind: /\.html?$/iu.test(path) ? 'html' : 'other', bytes: zip.files.get(path)?.size ?? null, parseStatus: null, analysisIssue: null }) });
  };
  const permissions = new Map(elements.filter((e) => /^uses-permission/u.test(e.name)).map((e) => said(e, 'name')).filter((n): n is string => n !== null).map((n) => [n, `permission:${n}`]));
  const asks: { at: Spot; name: string }[] = [];
  /** Texts kept apart from the code, by the number the code names them with. */
  const numbered = new Map<number, string | null>();
  const resourceText = (n: number) => {
    let known = numbered.get(n);
    if (known === undefined) { const v = table?.name(n)?.startsWith('string/') ? table.settle(table.value(n) ?? undefined) : null; numbered.set(n, known = v?.type === VALUE.text && v.text && WEB.test(v.text) ? v.text : null); }
    return known;
  };
  code.read({
    telling: (outside, name) => featureOf(outside, name) !== null || asksAList(outside, name), toLibrary: (outside) => tellingLibrary(outside) !== null, watches,
    onSkimmed: (what, fn) => {
      const from = code.types[code.typeOf[fn]!]!;
      const lib = library(from);
      if (!lib) return;
      const known = borrowed.get(lib) ?? { uses: new Map(), addresses: new Set() };
      borrowed.set(lib, known);
      if ('address' in what) { if (known.addresses.size < MOST.libraryAddresses && WEB.test(what.address)) known.addresses.add(what.address.trim()); return; }
      const [name, is] = [code.name(what.callee), featureOf(what.outside, code.name(what.callee))];
      // What a library calls in itself is only how it's made.
      if (!is || libraryOf(what.outside) === lib) return;
      const key = `${what.outside}.${name}`;
      const use = known.uses.get(key);
      if (use) { if (use.by.size < 8) use.by.add(from); } else if (known.uses.size < MOST.libraryUses) known.uses.set(key, { is, owner: what.outside, name, by: new Set([from]) });
    },
    onCall: (callee, outside, at) => {
      const is = featureOf(outside, code.name(callee));
      if (is) feature(at, is, outside, code.name(callee));
      else if (asksAList(outside, code.name(callee))) asking.add(at.fn);
      const from = tellingLibrary(outside);
      if (from) { const known = callers.get(from) ?? new Map<number, Spot>(); callers.set(from, known); if (known.size < MOST.callers && !known.has(at.fn)) known.set(at.fn, at); }
    },
    onField: (type, name, at) => { const is = featureOfField(type, name); if (is) feature(at, is, type, name, true); },
    onText: (value, at) => {
      if (value.length < 4) return;
      if (LOGGED_BY_LIBRARIES.has(value)) brought.add(at.fn);
      else if (WEB.test(value)) address(at, value, 'string-literal');
      else if (permissions.has(value)) asks.push({ at, name: value });
      else if (TABLE.test(value)) { const name = TABLE.exec(value)![1]!; if (!/^(?:android_metadata|room_master_table|sqlite_\w+|if)$/iu.test(name)) tables.push({ at, name }); }
      else { const f = featureOfText(value); if (f) feature(at, f.feature, f.name.split('.').slice(0, -1).join('.') || f.name, f.name.split('.').at(-1)!, f.isPlace); }
    },
    onNumber: (n, at) => { if (n >>> 24 === 0x7f) { const value = resourceText(n); if (value) address(at, value, 'string-resource'); } },
  });
  // --- databases whose name comes from whoever makes the class that opens them
  const namesFor = (constructor: number, nth: number, depth = 0): string[] => code.given(constructor).flatMap(({ args, at }) => {
    const from = args[nth + 1];
    const text = textOf(from ?? null);
    return text !== null ? [text] : from?.is === 'one' && from.given !== undefined && depth < 3 && at.fn !== constructor && code.name(at.fn) === '<init>' ? namesFor(at.fn, from.given, depth + 1) : [];
  });
  for (const { at, nth } of namedLater.slice(0, 40)) { const names = [...new Set(namesFor(at.fn, nth))].slice(0, 6); if (names.length) for (const name of names) store(at, 'sqlite', name, 'SQLiteOpenHelper'); else store(at, 'sqlite', null, 'SQLiteOpenHelper'); }
  // --- what it listens for while it runs, and what it asks of other apps
  const callsAny = (f: number, names: RegExp) => { for (const call of code.callsOf(f)) if (names.test(code.name(call >> 1))) return true; return false; };
  const action = (at: Spot, feature: 'events' | 'handoffs', name: string, mechanism: string, basis: string) => findings.push({ at, id: `${feature}:${name}`, relation: 'references', basis, mechanism, make: () => ({ ...seen, id: `${feature}:${name}`, kind: 'external-member', label: name, declaringType: 'android.content.Intent', name, parameterTypes: [], returnType: null, feature }) });
  const isOthers = (name: string) => name.length < 200 && /^[\w.]+\.\w+$/u.test(name) && !isOwn(name) && !name.startsWith(id);
  for (const { at, action: name } of events) if (listening.has(at.fn) && isOthers(name)) action(at, 'events', name, 'registerReceiver', 'The function starts listening for it.');
  for (const { at, action: name } of asked) {
    if (!callsAny(at.fn, /^(?:startActivit(?:y|ies)\w*|launch|createChooser)$/u) || !isOthers(name) || name === 'android.intent.action.MAIN') continue;
    if (name === 'android.intent.action.CALL') feature(at, 'calls', 'android.content.Intent', 'ACTION_CALL');
    else action(at, 'handoffs', name, 'startActivity', 'The function asks for it, for any app that can do it.');
  }
  for (const x of findings) if (x.isPlace && !asking.has(x.at.fn)) { x.relation = 'references'; x.basis = 'The function names where the phone keeps them. What it does with that wasn’t seen.'; }

  // --- what a library is told to ask a server for, by a note on each function: `@GET("notes/{id}")`
  const routes = new Map<number, string[]>();
  for (const type of code.classes()) {
    const at = code.place(type)!;
    if (!(at.dex.classFlags(at.row) & FLAG.interface)) continue;
    for (const [row, marks] of at.dex.marks(at.row).methods) for (const m of marks) {
      const [kind, value] = [plain(at.dex.type(m.type)), m.values.get('value')];
      const verb = VERB.exec(kind)?.[1];
      if (value?.kind !== 'text' || !value.value || (verb === undefined && (!isCut(kind) || !/^\/?[\w{}.-]+(?:\/[\w{}.:-]+)+\/?$/u.test(value.value)))) continue;
      const f = code.own(type).find((g) => code.name(g) === at.dex.text(at.dex.methodText(row)));
      if (f === undefined || routes.size > MOST.addresses) continue;
      const route = WEB.test(value.value) ? value.value : `${verb ? `${verb} ` : ''}/${value.value.replace(/^\//u, '')}`;
      routes.set(f, [...routes.get(f) ?? [], route]);
    }
  }
  const ask = (at: Spot, route: string) => findings.push({ at, id: `address:${route}`, relation: 'calls', basis: 'The function is a request to a server, by the note on it.', mechanism: 'note', make: () => ({ ...seen, id: `address:${route}`, kind: 'endpoint', label: route, endpointKind: 'route', value: route, mechanism: 'note on a function', assessment: { verdict: 'plausible', heuristic: 'endpoint-shape', basis: 'The path of a request, on the function that makes it.' } }) });
  if (routes.size) {
    for (const [f, all] of routes) for (const route of all) ask({ fn: f, at: 0 }, route);
    for (const type of code.classes()) for (const f of code.own(type)) for (const call of code.callsOf(f)) for (const route of routes.get(call >> 1) ?? []) ask({ fn: f, at: 0 }, route);
  }

  // --- where the pieces that the compiler made were written
  const homes = new Map<number, number>();
  const realType = new Map<number, number>();
  const typeHome = (t: number): number => {
    let h = realType.get(t);
    if (h === undefined) { const name = code.types[t]!; const real = writtenIn(name); h = real === name ? t : code.type(real); if (h < 0 || !code.isInApp(h)) h = t; realType.set(t, h); }
    return h;
  };
  /** The function a person wrote that this one is a piece of: itself, for most. */
  const home = (f: number, depth = 0): number => {
    const known = homes.get(f);
    if (known !== undefined) return known;
    homes.set(f, f);
    const type = code.typeOf[f]!;
    const real = typeHome(type);
    let out = f;
    const inClass = (t: number, name: string | null | undefined) => (name ? code.own(t).find((g) => g !== f && code.codeOf[g] && code.name(g) === name) : undefined);
    if (real === type || isCompanion(code.types[type]!)) {
      const name = code.name(f);
      const short = /^access\$\d+$|^-\$\$Nest\$|^\$r8\$lambda\$/u.test(name) ? [...code.callsOf(f)].map((call) => call >> 1).find((g) => code.typeOf[g] === type && code.codeOf[g]) : undefined;
      // One that calls nothing of its own class is known by who makes the small class that calls it.
      const maker = short === undefined && name.startsWith('$r8$lambda$') ? code.callersOf(f).find((g) => code.typeOf[g] !== type) : undefined;
      const from = inClass(type, madeFrom(name)) ?? short ?? maker;
      if (from !== undefined && depth < 8) out = home(from, depth + 1);
    } else {
      const users = code.makersOf(f).filter((g) => code.typeOf[g] !== type);
      const from = users.find((g) => typeHome(code.typeOf[g]!) === real) ?? inClass(real, code.types[type]!.split('$').find((p, i) => i > 0 && /^[a-z]\w*$/u.test(p))) ?? users[0];
      if (from !== undefined && depth < 8) out = home(from, depth + 1);
    }
    homes.set(f, out);
    return out;
  };

  // --- the app, its parts and what they ask for
  d.nodes.push({ ...seen, id: 'apk', kind: 'file', label: app.name, path: '', fileKind: 'other', bytes: source.size, parseStatus: 'complete', analysisIssue: null });
  d.nodes.push({ ...seen, id: 'app', kind: 'package', label: id, name: id, version: said(manifest, 'versionName'), path: 'AndroidManifest.xml', main: components.find((c) => c.launcher)?.className ?? null });
  d.link('apk', 'contains', 'app', 'The manifest names it.');
  const inManifest: Evidence = { ...d.seen, location: { kind: 'artifact-path', file: 'AndroidManifest.xml' } };
  const limits = permissionLimits(text);
  for (const [name, key] of permissions) {
    d.nodes.push({ ...seen, evidence: [inManifest], id: key, kind: 'android-permission', label: name.replace(/^android\.permission\./u, ''), name, maxSdkVersion: limits.get(name) ?? null });
    d.link('app', 'contains', key, 'The manifest asks for it.');
  }
  const typeIds = new Map<number, string>();
  for (const c of components) {
    const [key, type] = [`part:${c.className}`, code.type(c.className)];
    if (type >= 0) { if (typeIds.has(type)) continue; typeIds.set(type, key); }
    const title = titles.get(c.className);
    const node: AndroidComponentNode = {
      ...seen, evidence: [inManifest], id: key, kind: 'android-component', label: c.className.split('.').pop()!, componentType: c.componentType, className: c.className, exported: c.exported, intentActions: c.intentActions,
      authorities: c.authorities, launcher: c.launcher, ...(c.permission === undefined ? {} : { permission: c.permission }), opens: c.opens, ...(title ? { title } : {}),
      ...(c.aliases ? { aliases: c.aliases.slice(0, 200).map((a) => { const called = titles.get(full(a.name)); return { ...a, name: a.name.slice(a.name.lastIndexOf('.') + 1).slice(0, 200), ...(called ? { title: called } : {}) }; }) } : {}),
    };
    d.nodes.push(node);
    d.link('app', 'contains', key, 'The manifest declares it.');
  }

  // --- how to show a class, a function and a place in the code
  const first = said(application, 'name');
  const firstType = first ? code.type(full(first)) : -1;
  let types = 0, functions = 0;
  const sourceOf = (type: number) => { const s = code.sourceFile(type); return s && /^[\w$-]+\.(?:java|kt|kts|scala|groovy)$/u.test(s) ? s : null; };
  const typeNode = (type: number): string => {
    const known = typeIds.get(type);
    if (known) return known;
    const name = code.types[type]!;
    const key = `class:${dotted(name)}`;
    typeIds.set(type, key);
    types++;
    const dot = name.lastIndexOf('.');
    const base = code.base(type);
    const file = sourceOf(type);
    const node: ManagedTypeNode = {
      ...seen, evidence: [{ ...d.seen, location: { kind: 'artifact-path', file: 'classes.dex' } }], id: key, kind: 'managed-type', label: dotted(name.slice(dot + 1)), fullName: dotted(name), namespace: dot > 0 ? name.slice(0, dot) : '', name: dotted(name.slice(dot + 1)),
      compilerGenerated: MADE.test(name), fields: [],
      ...(base && base !== 'java.lang.Object' ? { extends: dotted(base) } : {}), ...(file ? { sourceFile: file } : {}), ...(type === firstType ? { runsFirst: true } : {}), ...(isCut(name) ? { renamed: true } : {}),
    };
    d.nodes.push(node);
    const outer = name.includes('$', dot + 1) ? code.type(name.slice(0, name.lastIndexOf('$'))) : -1;
    d.link(outer >= 0 && code.isRead[outer] ? typeNode(outer) : 'app', 'contains', key, 'The class is in the app.');
    return key;
  };
  // Build tools give dozens of unrelated functions of one class the same name. Those are told apart by what they take.
  const shared = new Map<number, Set<string>>();
  /** The class a function is shown in: a companion's functions are the class's own. */
  const shownIn = (f: number): number => { const t = code.typeOf[f]!; return isCompanion(code.types[t]!) ? typeHome(t) : t; };
  const functionKey = (f: number): string => {
    const [type, name] = [code.typeOf[f]!, code.name(f)];
    let twice = shared.get(type);
    if (!twice) { const all = new Map<string, Set<number>>(); for (const g of code.own(type)) all.set(code.name(g), (all.get(code.name(g)) ?? new Set()).add(code.protoOf[g]!)); shared.set(type, twice = new Set([...all].filter(([, protos]) => protos.size > 1).map(([n]) => n))); }
    return `code:${dotted(code.types[shownIn(f)]!)}#${name}${twice.has(name) ? `(${code.takes(f).map((t) => t.split('.').pop()).join()})${code.gives(f).split('.').pop()}` : ''}${code.piece(f)}`;
  };
  const functionIds = new Map<string, string>();
  const launcher = components.find((c) => c.launcher)?.className;
  const functionNode = (f: number): string => {
    const type = shownIn(f);
    const [owner, name] = [typeNode(type), code.name(f)];
    const key = functionKey(f);
    if (!functionIds.has(key)) {
      functionIds.set(key, key);
      functions++;
      const file = sourceOf(type);
      const line = file && code.codeOf[f] ? code.line({ fn: f, at: 0 }) : null;
      d.nodes.push({ ...seen, ...(file && line ? { evidence: [{ ...d.seen, location: place(file, line) }] } : {}), id: key, kind: 'managed-method', label: `${dotted(code.types[type]!.split('.').pop()!)}.${name}`, declaringType: dotted(code.types[type]!), name, ilSize: null, pinvoke: (code.flagsOf[f]! & FLAG.native) !== 0, entryPoint: name === 'onCreate' && code.types[type] === launcher });
      d.link(owner, 'contains', key, 'The function is in the class.');
    }
    return key;
  };
  const evidenceAt = (at: Spot): Evidence => {
    const file = sourceOf(typeHome(code.typeOf[at.fn]!)) ?? sourceOf(code.typeOf[at.fn]!);
    const line = file ? code.line(at) : null;
    return file && line ? { ...d.seen, location: place(file, line) } : d.seen;
  };

  if (firstType >= 0 && code.isRead[firstType]) typeNode(firstType);

  // --- from each part to everything its code can get to
  const partTypes = [...parts.keys()].filter((t) => code.isInApp(t) && code.isRead[t]);
  const near = code.reach(partTypes);
  const start = firstType >= 0 && code.isRead[firstType] ? code.reach([firstType]) : null;
  const walked = new Set<string>();
  const mayBe: Evidence = { ...d.seen, state: 'inferred', confidence: 'medium' };
  /** What a function of something that listens or runs later waits for. Null for one that's called in the usual way. */
  const wait = (f: number): string | null => {
    const kinds: string[] = [];
    for (let t = code.typeOf[f]!, i = 0; t !== -1 && i < 8; t = code.superOf[t] ?? -1, i++) kinds.push(code.types[t]!, ...code.implemented(t).map((x) => code.types[x]!));
    return waitsFor(kinds, code.name(f));
  };
  /** The small class that a button is given calls the piece of code that was written for it: from `lambda$onCreate$0` to that class's `onClick`. */
  let handedTo: Map<number, number> | null = null;
  const pieceWaits = (f: number): string | null => {
    if (home(f) === f || ACCESSOR.test(code.name(f))) return null;
    if (!handedTo) { handedTo = new Map(); for (const t of code.classes()) if (typeHome(t) !== t) for (const g of code.own(t)) for (const call of code.callsOf(g)) if (!handedTo.has(call >> 1)) handedTo.set(call >> 1, g); }
    const by = handedTo.get(f);
    return wait(f) ?? (by === undefined ? null : wait(by));
  };
  /** Puts the ways from the parts to a function on the map. Gives what a piece of code inside the last function there waits for. */
  const lead = (f: number): { when?: string } => {
    const from = near.from(f);
    const ways = from.length ? from.map((root) => near.way(f, root)) : start?.from(f).map((root) => start.way(f, root)) ?? [];
    let last: string | null | undefined;
    for (const way of ways) {
      if (functions > MOST.functions) break;
      // Code that a function hands to a button is a piece of that function, and only runs when the button is pressed.
      let when = pieceWaits(way[0]!);
      for (let i = 1; i < way.length; i++) {
        const [from, to] = [home(way[i - 1]!), home(way[i]!)];
        if (from === to) { when = pieceWaits(way[i]!) ?? when; continue; }
        const key = `${from} ${to} ${when ?? ''}`;
        if (!walked.has(key)) {
          walked.add(key);
          const isPlain = code.isPlain(way[i - 1]!, way[i]!);
          const waits = when ?? (isPlain ? null : wait(way[i]!));
          d.link(functionNode(from), 'calls', functionNode(to), isPlain ? 'The function’s code calls it.' : 'The function makes or calls something that may run it.', { mechanism: isPlain ? 'invoke' : 'new', ...(waits ? { when: waits } : {}) }, isPlain ? d.seen : mayBe);
        }
        when = pieceWaits(way[i]!);
      }
      last = last === undefined ? when : when && last;
    }
    return last ? { when: last } : {};
  };
  const isShown = (f: number) => { const name = code.types[code.typeOf[home(f)]!]!; return isOwn(name) || parts.has(code.typeOf[home(f)]!) || code.typeOf[home(f)] === firstType; };

  const made = new Set<string>();
  let left = 0;
  for (const x of findings) {
    if (brought.has(x.at.fn)) continue;
    const reached = isShown(x.at.fn) || near.from(x.at.fn).length > 0 || (start?.from(x.at.fn).length ?? 0) > 0;
    if (!made.has(x.id)) {
      // Code that nothing seen leads to may never run. Its addresses, and what it could use of the phone, are still in the app.
      if (!reached && !/^(?:address|use):/u.test(x.id)) continue;
      if (x.id.startsWith('address:') && made.size > MOST.addresses * 4) { left++; continue; }
      made.add(x.id);
      d.nodes.push(x.make());
    }
    const isUse = x.id.startsWith('use:');
    if ((!reached && !isUse) || functions > MOST.functions || types > MOST.types) { if (reached) left++; continue; }
    d.link(functionNode(home(x.at.fn)), x.relation, x.id, x.basis, { mechanism: x.mechanism, ...lead(x.at.fn) }, evidenceAt(x.at));
  }
  for (const { at, name } of asks) if (isShown(at.fn) || near.from(at.fn).length) d.link(functionNode(home(at.fn)), 'references', permissions.get(name)!, 'The function names this permission.', { mechanism: 'permission name', ...lead(at.fn) }, evidenceAt(at));
  for (const { at, type, isName } of opens) {
    // A name alone also serves to switch a part on or off.
    if (isName && !callsAny(at.fn, /^setComponent$/u) && !callsAny(at.fn, STARTS)) continue;
    const from = home(at.fn);
    if (!isShown(at.fn) && !near.from(at.fn).length && !start?.from(at.fn).length) continue;
    if (shownIn(from) === type) {
      // `startActivity(SettingsActivity.newIntent(this))`: the class makes the Intent for itself, and whoever calls that opens it.
      const seenHere = new Set([at.fn]);
      let now = [at.fn];
      for (let k = 0; k < 3 && now.length; k++) {
        const next: number[] = [];
        for (const made of now) for (const g of code.callersOf(made)) {
          if (seenHere.has(g)) continue;
          seenHere.add(g);
          if (shownIn(home(g)) === type) { next.push(g); continue; }
          if (!isShown(g) && !near.from(g).length && !start?.from(g).length) continue;
          d.link(functionNode(home(g)), 'invokes', typeIds.get(type)!, 'The function asks the class for an Intent for itself.', { mechanism: code.name(made), ...lead(g) }, evidenceAt(code.placeOf(g, made)));
        }
        now = next;
      }
      continue;
    }
    const how = [...new Set([...code.callsOf(at.fn)].map((call) => code.name(call >> 1)).filter((n) => STARTS.test(n)))];
    // Made for a notification, an alarm or a widget: it opens when somebody taps that, or when the time comes.
    const isForLater = how.length > 0 && how.every((n) => /^get[A-Z]/u.test(n));
    d.link(functionNode(from), 'invokes', typeIds.get(type)!, how.length ? 'The function makes an Intent for it, and starts something.' : 'The function makes an Intent for it.', { mechanism: how[0] ?? 'Intent', ...lead(at.fn), ...(isForLater ? { when: 'notification' } : {}) }, evidenceAt(at));
  }

  // --- web pages inside that may call the app
  for (const { at, name, type } of bridges) {
    const key = `bridge:${name}`;
    const members = new Map<string, number>();
    for (let t = type, i = 0; t >= 0 && i < 16; t = code.superOf[t]!, i++) {
      const at = code.place(t);
      if (!at) break;
      for (const [row, marks] of at.dex.marks(at.row).methods) if (marks.some((m) => at.dex.type(m.type) === 'Landroid/webkit/JavascriptInterface;')) { const n = at.dex.text(at.dex.methodText(row)); const f = code.own(t).find((g) => code.name(g) === n); if (!members.has(n) && f !== undefined) members.set(n, f); }
    }
    const known = d.nodes.find((n) => n.id === key);
    if (!known) d.nodes.push({ ...seen, id: key, kind: 'bridge-api', label: `window.${name}`, apiKey: name, world: 'android-webview', members: [...members.keys()], unknownMemberCount: members.size ? 0 : 1 });
    d.link(functionNode(home(at.fn)), 'exposes', key, 'The function offers it to the pages in a web view.', { mechanism: 'addJavascriptInterface', ...lead(at.fn) }, evidenceAt(at));
    for (const [member, f] of members) if (code.isRead[code.typeOf[f]!]) d.link(key, 'calls', functionNode(f), 'The function is marked for pages to call.', { mechanism: `window.${name}.${member}` });
  }

  // --- databases and the tables made in them
  const stored = d.nodes.filter((n): n is Extract<StudioNode, { kind: 'storage' }> => n.kind === 'storage' && n.storageKind === 'sqlite');
  if (tables.length) {
    const opening = new Set(d.nodes.flatMap((n) => (n.kind === 'managed-method' && [...d.edges.values()].some((e) => e.source === n.id && e.relation === 'persists_to') ? [n.declaringType] : [])));
    /** A small helper makes its table in a database that it's handed. Whose that is, its callers know. */
    const ownerOf = (f: number): number => {
      const mine = typeHome(code.typeOf[f]!);
      if (opening.has(dotted(code.types[mine]!)) || !code.takes(f).some((t) => /SQLiteDatabase;?$/u.test(t))) return mine;
      const seenHere = new Set([f]);
      let now = [f];
      for (let k = 0; k < 3 && now.length; k++) {
        const next: number[] = [];
        for (const g of now) for (const caller of code.callersOf(g)) {
          const of = typeHome(code.typeOf[caller]!);
          if (opening.has(dotted(code.types[of]!)) || of !== mine && isDatabaseHelper(of)) return of;
          if (!seenHere.has(caller)) { seenHere.add(caller); next.push(caller); }
        }
        now = next;
      }
      return mine;
    };
    const isDatabaseHelper = (type: number) => { for (let t = type, i = 0; t >= 0 && i < 12; i++) { if (/SQLiteOpenHelper;?$/u.test(code.types[t]!)) return true; t = code.isRead[t] ? code.superOf[t]! : -1; } return false; };
    const whose = new Map<number, Set<string>>();
    /** Where the first of each owner's tables is made. */
    const madeAt = new Map<number, Spot>();
    for (const { at, name } of tables) { if (!isShown(at.fn) && !near.from(at.fn).length && !start?.from(at.fn).length) continue; const t = ownerOf(at.fn); if (!madeAt.has(t)) madeAt.set(t, at); (whose.get(t) ?? whose.set(t, new Set()).get(t)!).add(name); }
    // Which classes open each: one can open several files that hold the same tables, such as one for every person.
    const classOf = new Map(d.nodes.flatMap((n) => (n.kind === 'managed-method' ? [[n.id, n.declaringType] as const] : [])));
    const openers = new Map<string, Set<string>>();
    for (const e of d.edges.values()) if (e.relation === 'persists_to' && classOf.has(e.source)) openers.set(e.target, (openers.get(e.target) ?? new Set()).add(classOf.get(e.source)!));
    const outer = (name: string) => name.split(/[$.](?=[A-Z][\w$]*$)/u)[0]!;
    for (const [type, names] of whose) {
      const itself = dotted(code.types[type]!);
      const own = stored.filter((s) => openers.get(s.id)?.has(itself));
      const opensIt = own.length ? own : stored.filter((s) => [...openers.get(s.id) ?? []].some((o) => o.startsWith(`${itself}.`) || itself.startsWith(`${o}.`) || (code.types[type]!.includes('$') && outer(o) === outer(itself))));
      const at = opensIt.length ? opensIt : stored.length === 1 && whose.size === 1 ? stored : [];
      for (const s of at) { s.tables = [...new Set([...s.tables ?? [], ...names])].slice(0, 200); if (s.name === null) s.label = s.tables.slice(0, 3).join(', '); }
      if (at.length) continue;
      const key = `storage:sqlite:tables:${code.types[type]}`;
      d.nodes.push({ ...seen, id: key, kind: 'storage', label: [...names].slice(0, 3).join(', '), storageKind: 'sqlite', name: null, mechanism: 'sql:CREATE TABLE', tables: [...names].slice(0, 200) });
      const from = madeAt.get(type)!;
      d.link(functionNode(home(from.fn)), 'persists_to', key, 'The function makes these tables.', { mechanism: 'CREATE TABLE' }, evidenceAt(from));
      lead(from.fn);
    }
  }

  // --- the app's own classes
  const own = [...code.classes()].filter((t) => typeHome(t) === t && isOwn(code.types[t]!));
  const written1 = own.flatMap((t) => code.own(t)).filter((f) => code.codeOf[f] && home(f) === f && !isEmptyStart(code, f) && !(code.flagsOf[f]! & FLAG.synthetic));
  const whole = written1.length <= MOST.ownFunctions;
  if (whole) {
    for (const f of written1) functionNode(f);
    const isListed = new Set(written1);
    for (const f of allPieces(code, own, typeHome)) {
      const from = home(f);
      if (!isListed.has(from)) continue;
      const waits = pieceWaits(f);
      const later = (when: string | null) => (when ? { when } : {});
      for (const call of code.callsOf(f)) { const all = code.answers(call); for (const g of all) { const to = home(g); if (to !== from && isListed.has(to)) d.link(functionNode(from), 'calls', functionNode(to), all.length === 1 ? 'The function’s code calls it.' : 'The function’s code calls something that may be this.', { mechanism: 'invoke', ...later(waits) }, all.length === 1 ? d.seen : mayBe); } }
      for (const [t, list] of code.hands(f)) if (!typeIds.has(t) || !parts.has(t)) for (const g of list) { const to = home(g); if (to !== from && isListed.has(to)) d.link(functionNode(from), 'calls', functionNode(to), 'The function makes something whose code this is, to be called later.', { mechanism: 'new', ...later(waits ?? wait(g)) }, mayBe); }
    }
  }

  // --- libraries, native code and what it was made with
  const inside = new Map<string, number>();
  for (const dex of dexes) for (let c = 0; c < dex.classes; c++) { const l = library(plain(dex.type(dex.classType(c)))); if (l) inside.set(l, (inside.get(l) ?? 0) + 1); }
  const versions = await libraryVersions(zip, files);
  for (const [name, classes] of [...inside].sort((a, b) => b[1] - a[1]).slice(0, MOST.libraries)) {
    d.nodes.push({ evidence: [{ ...d.seen, state: 'inferred', confidence: 'high' }], origin: seenBy('Its classes go by this library’s name.'), id: `library:${name}`, kind: 'package', label: name, name, version: versions.get(name) ?? null, path: '', main: null, classes });
    d.link('app', 'contains', `library:${name}`, 'Its classes are in the app.');
  }
  for (const [name, found] of callers) {
    if (!inside.has(name) || !d.nodes.some((n) => n.id === `library:${name}`)) continue;
    for (const [f, at] of found) if (functions <= MOST.functions && (isShown(f) || near.from(f).length || start?.from(f).length)) d.link(functionNode(home(f)), 'calls', `library:${name}`, 'The function’s code calls it.', { mechanism: 'invoke', ...lead(f) }, evidenceAt(at));
  }
  for (const [name, { uses, addresses }] of borrowed) {
    const from = `library:${name}`;
    if (!inside.has(name) || !d.nodes.some((n) => n.id === from)) continue;
    const list = (all: Set<string>) => [...all].slice(0, 3).map((x) => dotted(x)).join(', ');
    for (const [key, { is, owner, name: member, by }] of uses) {
      const to = `use:${key}`;
      if (!made.has(to)) { made.add(to); d.nodes.push({ ...seen, id: to, kind: 'external-member', label: `${dotted(owner)}.${member}`, declaringType: dotted(owner), name: member, parameterTypes: [], returnType: null, feature: is }); }
      d.link(from, 'calls', to, `Code in classes named like this library’s calls it: ${list(by)}.`, { mechanism: 'invoke' });
    }
    for (const value of addresses) {
      const assessment = assessEndpoint({ value, mechanism: 'string-literal' });
      if (assessment.verdict === 'unlikely' || value.length > 500) continue;
      const to = `address:${value}`;
      if (!made.has(to)) { if (made.size > MOST.addresses * 6) break; made.add(to); d.nodes.push({ ...seen, id: to, kind: 'endpoint', label: value, endpointKind: 'network', value, mechanism: 'string-literal', assessment }); }
      d.link(from, 'calls', to, 'Code in classes named like this library’s has this address in it.', { mechanism: 'string-literal' });
    }
  }
  const native = nativeFiles(files);
  for (const path of native) { d.nodes.push({ ...seen, id: `file:${path}`, kind: 'file', label: path.split('/').pop()!, path, fileKind: 'other', bytes: zip.files.get(path)!.size, parseStatus: null, analysisIssue: null }); d.link('app', 'contains', `file:${path}`, 'It’s in the app.'); }
  for (const { at, name } of libraries) {
    const path = native.find((p) => p.endsWith(`/lib${name}.so`));
    if (!path || !(isShown(at.fn) || near.from(at.fn).length)) continue;
    d.link(functionNode(home(at.fn)), 'loads', `file:${path}`, 'The function loads it.', { mechanism: 'System.loadLibrary', ...lead(at.fn) }, evidenceAt(at));
  }

  // --- the app's own code in other languages: only what it names
  for (const { path, name, language, texts, libraries: brings } of await codeInside(zip)) {
    const key = `file:${name ? `${path}/${name}` : path}`;
    const known = d.nodes.find((n) => n.id === key);
    if (known?.kind === 'file') known.ownCode = language;
    else { d.nodes.push({ ...seen, id: key, kind: 'file', label: name ?? path.split('/').pop()!, path: key.slice(5), fileKind: 'other', bytes: zip.files.get(path)?.size ?? null, parseStatus: null, analysisIssue: null, ownCode: language }); d.link('app', 'contains', key, 'It’s in the app.'); }
    const inFile: Evidence = { ...d.seen, location: { kind: 'artifact-path', file: path } };
    let named = 0;
    for (const text of new Set(texts)) {
      const value = text.trim();
      if (!WEB.test(value) || /\s/u.test(value) || value.length > 500 || named > MOST.addresses) continue;
      const assessment = assessEndpoint({ value, mechanism: 'string-literal' });
      if (assessment.verdict === 'unlikely') continue;
      named++;
      const address = `address:${value}`;
      if (!made.has(address)) { made.add(address); d.nodes.push({ ...seen, evidence: [inFile], id: address, kind: 'endpoint', label: value, endpointKind: 'network', value, mechanism: 'string-literal', assessment }); }
      d.link(key, 'calls', address, 'The code in this file has this address in it.', { mechanism: 'string-literal' }, inFile);
    }
    for (const lib of brings ?? []) if (!inside.has(lib)) { inside.set(lib, 0); d.nodes.push({ evidence: [inFile], origin: seenBy('Flutter lists it among the licenses.'), id: `library:${lib}`, kind: 'package', label: lib, name: lib, version: null, path: '', main: null }); d.link('app', 'contains', `library:${lib}`, 'It’s in the app.'); }
  }

  const all = own.length;
  const cut = [...code.classes()].filter((t) => isCut(code.types[t]!)).length;
  const isCutApp = cut > all;
  const skimmed = [...inside.values()].reduce((x, y) => x + y, 0);
  const truncated = left > 0 || functions > MOST.functions || !whole || dexes.length < taken.size || !code.isWhole;
  const coverage = truncated ? 'partial' : 'complete';
  const count = (kind: StudioNode['kind']) => d.nodes.filter((n) => n.kind === kind).length;
  const n = (x: number) => x.toLocaleString('en-US');
  const launched = components.find((c) => c.launcher)?.className;
  const project = d.project({
    target: { name: id, version: said(manifest, 'versionName')?.slice(0, 60) ?? null, format: 'apk', appKind: 'android', about: label && label !== id && !label.startsWith('@') ? { productName: label.replace(/\s+/gu, ' ').trim().slice(0, 100) } : {} },
    limitations: [
      'REA had no part in this map. This site read the app’s manifest and its compiled code by itself.',
      ...(isCutApp ? [`Most of the app’s classes had their names cut to a letter or two when it was built: ${n(cut)} of them.`] : []),
      ...(whole ? [] : ['The app has too many functions to show them all. This map has the ones that reach outside or open another part, and the ways that lead to them.']),
      'A way through the code says that it can get there, not that it does. Calls that are worked out while the app runs, by name or by number, stay out of sight.',
      ...(code.isWhole ? [] : ['Going through all of the app’s code would take too long, so some of it was left out.']),
      ...(skimmed ? [`${n(skimmed)} classes are named like those of ${n(inside.size)} well-known libraries. Their code was only skimmed, for what it uses of the phone and which addresses it names. Anybody can give a class such a name.`] : []),
      ...(cameIn.length > 1 ? [`The app came in ${n(cameIn.length)} parts, which were read as one: ${cameIn.slice(0, 12).join(', ')}${cameIn.length > 12 ? ' and more' : ''}.`] : []),
    ],
    truncated,
    findings: [
      found('components', components.length, 'complete', [`${components.filter((c) => c.exported && typeof c.permission !== 'string').length} are open to every other app, the first screen included`, ...(launched ? [`Launcher: ${launched.split('.').pop()}`] : [])]),
      found('permissions', permissions.size, 'complete', [`minSdk ${said(sdk, 'minSdkVersion') ?? 'not given'}, targetSdk ${said(sdk, 'targetSdkVersion') ?? 'not given'}`]),
      found('bridge-apis', count('bridge-api'), coverage, []),
      found('endpoints', count('endpoint'), coverage, ['Addresses written in the code or its texts']),
      found('storage', count('storage'), coverage, ['Names that the code opens them by']),
      found('types', count('managed-type'), coverage, [`Of the app’s own ${n(all)} classes, the ones that do something worth telling`, ...(skimmed ? [`${n(skimmed)} more classes are named like those of ${[...inside.keys()].slice(0, 3).join(', ')}${inside.size > 3 ? ` and ${n(inside.size - 3)} other libraries` : ''}, and were only skimmed. Anybody can give a class such a name`] : []), ...(isCutApp ? [`${n(cut)} classes have cut names`] : [])]),
      found('methods', count('managed-method'), coverage, []),
    ],
  });
  const sources = own.filter((t) => !MADE.test(code.types[t]!)).map(sourceOf).filter((s) => s !== null);
  // Told by its own classes alone: today's AndroidX leaves traces of Kotlin in every app.
  const inKotlin = sources.filter((s) => s.endsWith('.kt')).length / sources.length;
  const by = madeOf(files, inside, sources.length < 1 ? null : inKotlin > 2 / 3 ? 'Kotlin' : inKotlin < 1 / 3 ? 'Java' : 'Java and Kotlin');
  return { ...project, ...(by ? { target: { ...project.target, madeWith: by } } : {}), contents: listed(outer) };
}

/**
 * An app can come in several parts: one with its code, one with the machine code for a kind of phone, one for each
 * feature that's added later. An .apks, .xapk or .apkm file holds them all, and they're read as the one app they make.
 */
async function inOnePiece(zip: Zip): Promise<Zip> {
  if (zip.files.has('AndroidManifest.xml') || zip.files.has('base/manifest/AndroidManifest.xml')) return zip;
  const all = [...zip.files.values()].filter((f) => /^(?:[^/]+\/)?[^/]+\.apk$/iu.test(f.name));
  // Tools for testing add the same app again, whole, once for each kind of phone.
  const split = all.some((f) => !/^standalones?\//iu.test(f.name)) ? all.filter((f) => !/^standalones?\//iu.test(f.name)) : all.slice(0, 1);
  const isExtra = (name: string) => /(?:^|\/)(?:split_|config[._])|(?:^|\/)base-(?!master)/iu.test(name);
  const main = split.find((f) => /(?:^|\/)base(?:-master)?\.apk$/iu.test(f.name)) ?? split.filter((f) => !isExtra(f.name)).sort((a, b) => b.size - a.size)[0];
  const open = async (name: string) => { const inside = await zip.inner(name, MOST.partBytes); return inside && Zip.open(inside); };
  const whole = main && await open(main.name);
  if (!whole) return zip;
  whole.parts.push(main.name.split('/').pop()!);
  for (const f of split.filter((x) => x !== main).sort((a, b) => a.name.localeCompare(b.name)).slice(0, MOST.parts)) {
    const more = await open(f.name);
    const name = f.name.split('/').pop()!;
    // Pictures for other screens and texts in other languages add nothing.
    if (more && [...more.files.keys()].some((n) => /^(?:classes\d*\.dex|lib\/|assets\/)/u.test(n))) { whole.add(more, name); whole.parts.push(name); }
  }
  return whole;
}

/** Everything in the archive, for the list of files. Folders with very many are one entry. */
function listed(zip: Zip): { path: string; bytes: number; files?: number }[] {
  const folders = new Map<string, { path: string; bytes: number }[]>();
  for (const [name, f] of zip.files) {
    if (name.endsWith('/')) continue;
    const folder = name.slice(0, name.lastIndexOf('/') + 1);
    const list = folders.get(folder);
    const entry = { path: name.slice(0, 300), bytes: f.size };
    if (list) list.push(entry); else folders.set(folder, [entry]);
  }
  const sum = (all: { bytes: number }[]) => all.reduce((n, f) => n + f.bytes, 0);
  const out = [...folders].flatMap(([path, all]) => (path && all.length > MOST.together ? [{ path, bytes: sum(all), files: all.length }] : all));
  return out.length <= MOST.listed ? out : [...folders].slice(0, MOST.listed).map(([path, all]) => ({ path, bytes: sum(all), files: all.length }));
}

/** Classes that nobody wrote: lists of the app's texts and pictures, and what Android's tools add. */
const MADE = /(?:^|[.$])(?:R|BuildConfig)(?:\$|$)|_(?:Impl|Factory|MembersInjector|HiltModules)$|Binding(?:Impl)?$/u;
const place = (file: string, line: number): Evidence['location'] => ({ kind: 'source-range', file, start: { line, column: 0 }, end: { line, column: 0 } });
const plain = (type: string) => type.slice(1, -1).replaceAll('/', '.');

/** A constructor that only calls the one above it says nothing. */
function isEmptyStart(code: DexApp, f: number): boolean {
  if (code.name(f) !== '<init>') return false;
  const at = code.place(code.typeOf[f]!);
  return at !== null && at.dex.view.getUint32(code.codeOf[f]! + 12, true) <= 4;
}
/** The functions of these classes, and of the pieces the compiler cut from them. */
function* allPieces(code: DexApp, own: readonly number[], typeHome: (t: number) => number): Generator<number> {
  const isOwn = new Set(own);
  for (const t of code.classes()) if (isOwn.has(typeHome(t))) yield* code.own(t);
}

/** The manifest as REA's words for it are read, so that both are understood by the same rules. */
function asText(x: Xml, table: Table | null, depth = 0): string {
  if (!/^[\w.:-]+$/u.test(x.name) || depth > 32) return '';
  const safe = (s: string) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const attributes = [...x.attributes].map(([name, v]) => { const text = written(v, table); return /^\w+$/u.test(name) && text !== null ? ` android:${name}="${safe(text)}"` : ''; }).join('');
  return x.children.length ? `<${x.name}${attributes}>${x.children.map((c) => asText(c, table, depth + 1)).join('')}</${x.name}>` : `<${x.name}${attributes}/>`;
}

/** Its machine code, for one kind of processor: the others hold the same. */
function nativeFiles(files: readonly string[]): string[] {
  const all = files.filter((n) => /^lib\/[^/]+\/[^/]+\.so$/u.test(n));
  const kinds = [...new Set(all.map((n) => n.split('/')[1]!))];
  const kind = ['arm64-v8a', 'armeabi-v7a', 'x86_64'].find((k) => kinds.includes(k)) ?? kinds[0];
  return all.filter((n) => n.split('/')[1] === kind).slice(0, 400);
}

/** Build tools leave the version of some libraries beside the code. */
async function libraryVersions(zip: Zip, files: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const names: [RegExp, string][] = [
    [/^META-INF\/androidx\.room_room-runtime\.version$/u, 'Room'], [/^META-INF\/androidx\.work_work-runtime\.version$/u, 'WorkManager'], [/^META-INF\/androidx\.navigation_navigation-runtime(?:-android)?\.version$/u, 'Jetpack Navigation'],
    [/^META-INF\/androidx\.camera_camera-core\.version$/u, 'CameraX'], [/^META-INF\/androidx\.compose\.runtime_runtime(?:-android)?\.version$/u, 'Jetpack Compose'], [/^META-INF\/com\.google\.android\.material_material\.version$/u, 'Material Components'],
    [/^META-INF\/kotlinx_coroutines_core\.version$/u, 'Kotlin coroutines'], [/^META-INF\/com\.google\.dagger_dagger\.version$/u, 'Dagger'], [/^firebase-analytics\.properties$/u, 'Google Analytics'], [/^play-services-measurement\.properties$/u, 'Google Analytics'],
    [/^firebase-messaging\.properties$/u, 'Firebase Cloud Messaging'], [/^firebase-crashlytics\.properties$/u, 'Firebase Crashlytics'], [/^firebase-common\.properties$/u, 'Firebase'], [/^firebase-config\.properties$/u, 'Firebase Remote Config'],
    [/^play-services-ads\.properties$/u, 'AdMob'], [/^play-services-maps\.properties$/u, 'Google Maps'], [/^play-services-basement\.properties$/u, 'Google Play services'], [/^billing\.properties$/u, 'Google Play Billing'], [/^play-services-cast\.properties$/u, 'Google Cast'],
  ];
  for (const file of files) {
    const name = /\.(?:version|properties)$/u.test(file) ? names.find(([p]) => p.test(file))?.[1] : undefined;
    if (!name || out.has(name)) continue;
    const text = new TextDecoder().decode((await zip.read(file, 4_096)) ?? new Uint8Array());
    const version = (/^version=(.+)$/mu.exec(text)?.[1] ?? text).trim();
    if (/^\d[\w.+-]{0,30}$/u.test(version)) out.set(name, version);
  }
  return out;
}

/** What the app was built with, where that says more than `an Android app`. */
function madeOf(files: readonly string[], inside: ReadonlyMap<string, number>, language: 'Kotlin' | 'Java' | 'Java and Kotlin' | null): string | null {
  const has = (p: RegExp) => files.some((n) => p.test(n));
  if (has(/^lib\/[^/]+\/libflutter\.so$/u) || (inside.get('Flutter') ?? 0) > 100) return 'Flutter';
  if (has(/^lib\/[^/]+\/lib(?:unity|il2cpp)\.so$/u)) return 'Unity';
  if (has(/^lib\/[^/]+\/lib(?:UE4|Unreal)\.so$/u)) return 'Unreal Engine';
  if (has(/^lib\/[^/]+\/libgodot_android\.so$/u)) return 'Godot';
  if (has(/^lib\/[^/]+\/libcocos/u)) return 'Cocos2d-x';
  if (has(/^assets\/index\.android\.bundle$/u) || has(/^lib\/[^/]+\/libreactnative/u)) return 'React Native';
  if (has(/^assets\/capacitor\.config\.json$/u)) return 'Capacitor';
  if (has(/^assets\/www\/cordova\.js$/u) || inside.has('Cordova')) return 'Cordova';
  if (has(/^(?:assemblies\/|lib\/[^/]+\/lib(?:monodroid|xamarin-app)\.so$)/u)) return has(/Microsoft\.Maui/u) ? '.NET MAUI' : '.NET for Android';
  if (has(/^lib\/[^/]+\/libQt[56]Core/u)) return 'Qt';
  for (const name of ['NativeScript', 'Titanium', 'Kivy', 'Delphi', 'App Inventor', 'B4A', 'Codename One', 'libGDX', 'Solar2D', 'GameMaker', 'Defold', 'Ren\'Py']) if ((inside.get(name) ?? 0) > 5) return name;
  return (inside.get('Jetpack Compose') ?? 0) > 100 ? 'Kotlin and Jetpack Compose' : language;
}
