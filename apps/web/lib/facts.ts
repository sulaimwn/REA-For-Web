// What REA recorded about a part, as label and value pairs in plain words.
import type { Part, Reader } from '@rea-studio/anatomy';
import { bridgeFunctions, capital, isNodeBuiltin, upTo, wordFor } from '@rea-studio/anatomy';
import type { StudioNode } from '@rea-studio/schema';

export type Fact = [label: string, value: string];

const size = (bytes: number | null) => (bytes === null ? null : bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} bytes`);
const yes = (v: boolean | null, no = 'no') => (v === null ? null : v ? 'yes' : no);

const FOUND_BY: Record<string, string> = {
  'package.json:main': 'package.json names it as the starting file', 'editor:main': 'package.json names it as what the editor starts', 'editor:browser': 'package.json names it as what the editor starts in a browser', 'html-script-entrypoint': 'an HTML page in the app loads scripts',
  'BrowserWindow:webPreferences.preload': 'a window names it as its preload script', 'property:preload': 'code names it as a preload script',
  'manifest:background': 'the manifest names it as what runs in the background', 'manifest:content_scripts': 'the manifest puts it into websites', 'manifest:popup': 'the manifest opens it from the extension’s button', 'manifest:options': 'the manifest names it as the page for settings',
  'manifest:side-panel': 'the manifest names it as its panel', 'manifest:devtools': 'the manifest adds it to the developer tools', 'manifest:new-tab': 'the manifest puts it in place of new tabs', 'manifest:history': 'the manifest puts it in place of the history', 'manifest:bookmarks': 'the manifest puts it in place of the bookmarks', 'manifest:sandbox': 'the manifest names it as a page without rights',
};
const WHEN = { start: 'before the page loads', end: 'as soon as the page can be read', idle: 'once the page is there', asked: 'whenever the extension’s own code says so' };
const VARIANTS: Record<string, string> = {
  once: 'listens for it, one time', 'handle-once': 'answers it, one time', 'post-message': 'sends it, and can pass a private line along', 'send-to-host': 'sends it to the page around this one, not to the app', 'to-website': 'sends it to its scripts in websites',
};
const ROLES: Record<string, string> = {
  'os-default-client': 'asks the system to open such links with this app', handler: 'answers them itself, for its own pages', interceptor: 'steps in for addresses that already exist', 'privileged-scheme': 'gives them extra rights in its pages',
};
/** What a window's settings do, for whoever hasn't met them. */
const SETTINGS: Record<string, [on: string, off: string]> = {
  contextIsolation: ['the page’s own code can’t touch the preload script', 'the page’s own code can reach what the preload script uses'],
  nodeIntegration: ['the page’s code can use Node.js, and with it files and programs', 'the page’s code can’t use Node.js directly'],
  nodeIntegrationInWorker: ['background workers can use Node.js', 'background workers can’t use Node.js'],
  nodeIntegrationInSubFrames: ['pages inside the page can use Node.js or the preload script too', 'pages inside the page don’t get Node.js'],
  sandbox: ['the page runs shut off from the rest of the computer', 'the page isn’t shut off from the rest of the computer'],
  webSecurity: ['the usual rules between websites apply', 'the page may read data from other sites'],
  allowRunningInsecureContent: ['a secure page may load code over plain http', 'a secure page can’t load code over plain http'],
  webviewTag: ['pages may show other sites inside themselves', 'pages can’t show other sites inside themselves'],
  javascript: ['pages may run code', 'pages can’t run code'],
  devTools: ['the developer tools can be opened', 'the developer tools can’t be opened'],
  backgroundThrottling: ['the page slows down when it’s out of sight', 'the page keeps full speed when it’s out of sight'],
  spellcheck: ['spelling is checked', 'spelling isn’t checked'],
  enableRemoteModule: ['the page can use the main process’s objects directly', 'the page can’t use the main process’s objects directly'],
  experimentalFeatures: ['unfinished browser features are on', 'unfinished browser features are off'],
  offscreen: ['the page is drawn without being shown', 'the page is drawn on screen'],
};
const setting = (name: string, on: boolean) => {
  const says = Object.hasOwn(SETTINGS, name) ? SETTINGS[name]![on ? 0 : 1] : null;
  return `${on ? 'on' : 'off'}${says ? `: ${says}` : ''}`;
};
const SENDS: Record<string, string> = { invoke: 'sends it and waits for an answer', send: 'sends it', 'send-sync': 'sends it and blocks until answered', on: 'listens for it', handle: 'answers it' };

type Loose = [label: string, value: string | number | null | undefined];
/** The first of many names. All of them are on the map. */
const some = (names: string[], most = 40) => (names.length > most + 5 ? `${names.slice(0, most).join(', ')} and ${(names.length - most).toLocaleString('en-US')} more` : names.join(', '));

function nodeFacts(n: StudioNode, appKind: string, reader: Reader): Loose[] {
  switch (n.kind) {
    case 'process':
      return [['File', n.path], ['Written as', n.declaredPath === n.path ? null : n.declaredPath], ['Found because', wordFor(FOUND_BY, n.mechanism) ?? n.mechanism.replace(/^call:/u, 'code calls ')],
        ...(n.runs ? [['Put into', some(n.runs.on, 12) || null], ['Not into', some(n.runs.except, 12) || null], ['Runs', WHEN[n.runs.when]], ['Also in frames', n.runs.isInFrames ? 'yes, in pages inside of pages' : null], ['Among the page’s own scripts', n.runs.isInPage ? 'yes, so the page can see it' : null]] satisfies Loose[] : [])];
    case 'window':
      return [['Opened in', n.sourcePath], ['Preload script', n.preloadPath ?? 'none found'], ...n.webPreferences.filter((w) => w.name !== 'preload').map((w): Loose => [w.name, w.value === null ? w.expression ?? w.status : typeof w.value === 'boolean' ? setting(w.name, w.value) : String(w.value)])];
    case 'bridge-api':
      return [['Page sees it as', `window.${n.apiKey ?? '?'}`], ['Offers', some(bridgeFunctions(n).map((m) => `${m}()`)) || `functions ${reader} couldn’t read`], ['Not resolved', n.readMembers ? null : n.unknownMemberCount || null], ['Available to', n.world === 'isolated' ? 'the preload script’s own world only' : null]];
    case 'ipc-channel':
      if (n.isCommand) return [['Goes by', n.channel], ['Started by', n.usages.some((u) => u.operation === 'invoke') ? 'people, and by code in here' : null]];
      return [['Name', n.channel ?? `set while running (written as ${n.channelExpression ?? '?'})`], ...n.usages.map((u): Loose => [appKind === 'extension' ? u.side === 'main' ? 'In the background' : 'Elsewhere' : u.side === 'main' ? 'Main process' : 'Page side', (u.variant && wordFor(VARIANTS, u.variant)) ?? wordFor(SENDS, u.operation) ?? u.operation])];
    case 'ipc-handler':
      if (n.isCommand) return [['Runs for', n.channel]];
      if (appKind === 'extension') return [['Runs in', n.side === 'main' ? 'the background' : 'a page of the extension’s or a website'], ['Answers', n.channel]];
      return [['Runs in', n.side === 'main' ? 'the main process' : 'the page or its preload script'], ['Answers', n.channel ?? `a name set while running (written as ${n.channelExpression ?? '?'})`], ['Registered with', n.variant === 'handle-once' ? 'handleOnce, so only the first sender gets a reply' : n.operation === 'handle' ? 'handle, so the sender gets a reply' : n.variant ?? n.operation], ['Handler', n.handlerKind === 'inline-function' ? 'written in place' : n.handlerKind === 'identifier' ? 'a named function' : n.handlerKind]];
    case 'native-addon':
      return [['File', n.path], ['Size', size(n.bytes)], ['The app asks it for', n.requestedMembers?.map((m) => `${m}()`).join(', ') || null]];
    case 'link-scheme':
      return [['Links look like', n.scheme ? `${n.scheme}://…` : `a name set while running (written as ${n.schemeExpression ?? '?'})`], ['What the app does', n.roles?.map((r) => wordFor(ROLES, r)).filter(Boolean).join('; ') || null]];
    case 'endpoint':
      return [['Written as', n.value], ['Found in', n.mechanism === 'string-literal' ? 'a piece of text in the code' : n.mechanism.replace(/^call:/u, 'a call to ').replace(/^property:/u, 'a property called ')],
        ['This site’s guess', n.assessment ? `${n.assessment.verdict === 'plausible' ? 'Probably a real address.' : 'Probably not an address.'} ${n.assessment.basis}` : 'Not judged. It may not be a real address.']];
    case 'storage':
      return [['Name', n.name ?? (n.tables ? 'not read' : 'set while running')], ['Tables', n.tables && some(n.tables)], ['Found in', n.mechanism === 'string-literal' ? 'a piece of text in the program' : n.mechanism.replace(/^call:/u, 'a call to ').replace(/^sql:/u, 'a database command, ')]];
    case 'worker':
      return [['Started with', n.expression], ['File', n.resolvedPath ?? `${capital(reader)} couldn’t tell which file`]];
    case 'file':
      return [['File', n.path || 'the whole app'], ['Size', size(n.bytes)], ['Read', n.parseStatus === 'complete' ? 'fully' : n.parseStatus === 'partial' ? 'in part' : null], ['Problem', n.analysisIssue ? `${n.analysisIssue.message} (${n.analysisIssue.code})` : null]];
    case 'source-file':
      return [['Original path', n.path], ['Name in the map', n.originalName === n.path ? null : n.originalName], ['From', n.sourceMapPath], ['Code included', yes(n.contentAvailable)]];
    case 'source-map':
      return [['File', n.path], ['Shipped with the app', yes(n.available, 'no, only mentioned')]];
    case 'module':
      return [['File', n.path], ['Module type', n.format === 'esm' ? 'ES module' : n.format === 'commonjs' ? 'CommonJS' : null], ['Exports', n.bundler ? null : n.exportNames.join(', ') || null]];
    case 'browser-permission':
      return [['Written as', n.name], ['Asked for', n.isOptional ? 'later, if at all' : 'when it’s installed']];
    case 'external-module':
      if (appKind === 'extension' || /^(?:program:|vscode$|computer$|web$)/u.test(n.specifier)) return [['Name', /^(?:program|extension):/u.test(n.specifier) ? n.label : null]];
      return [['Imported as', n.specifier || `a name ${reader} couldn’t read`], ['Found', isNodeBuiltin(n.specifier) ? 'it’s built into Node.js' : n.resolution === 'external' ? 'outside this app' : 'not in this app'], ['Imported from', n.evidence.length > 1 ? `${n.evidence.length} places` : null]];
    case 'bundle-chunk':
      return [['File', n.path]];
    case 'package':
      return [[n.path ? 'Package' : 'Library', n.name], ['Version', n.version], ['Starts at', n.main], ['File', n.path], ['Classes inside', n.classes?.toLocaleString('en-US')]];
    case 'analysis-gap':
      return [['Where', n.path], ['REA was trying to', n.operation.replaceAll(/[-_:]/gu, ' ')], ['What stopped it', n.failure ? `${n.failure.message} (${n.failure.code})` : null]];
    case 'assembly':
      return [['File', n.moduleName], ['Version', n.version], ['Starts at', n.entryPoint], ['Built for', n.architecture], ['.NET runtime', n.runtimeVersion], ['Only .NET code', yes(n.ilOnly)],
        ['Needs', n.references.map((r) => r.name).join(', ') || null], ['Files packed inside', n.resources.map((r) => r.name).join(', ') || null], ['Build id', n.mvid]];
    case 'managed-type':
      return [['Full name', n.fullName], ['Builds on', n.extends], ['Written in', n.sourceFile], ['When it runs', n.runsFirst ? 'first, before any part of the app does' : null], ['Its name', n.renamed ? 'was cut short when the app was built' : null], ['Fields', n.fields.join(', ') || null], ['Written by', n.compilerGenerated ? 'probably the compiler, judging by its name' : null]];
    case 'managed-method':
      return [['Class', n.declaringType], ['Size', n.ilSize ? `${n.ilSize} bytes of .NET code` : null], ['Hands over to native code', n.pinvoke ? 'yes' : null], [appKind === 'android' ? 'Probably runs when the app opens' : 'Starts the program', n.entryPoint ? 'yes' : null]];
    case 'native-function':
      if (n.texts?.length) return [...nodeFacts({ ...n, texts: [] }, appKind, reader), ['Texts it names', n.texts.map((t) => `“${t}”`).join('\n')]];
      return [['Package', n.package], ['Address', n.address], ['Looks like an entry point', n.entryPoint ? 'yes, judging by its name' : null]];
    case 'android-component':
      return [['Called', n.title && `“${n.title}”`], ['Class', n.className], ['Open to other apps', n.exported === null ? 'the manifest doesn’t say' : !n.exported ? 'no' : n.permission === null ? 'yes, to every app' : n.permission ? 'only with a permission' : 'yes, though it may ask for a permission'], ['Permission needed', n.permission], ['Opens', n.opens?.join(', ') || null], ['On the home screen', n.launcher ? 'yes' : null], ['Responds to', [...new Set(n.intentActions)].join(', ') || null], ['Data address', n.authorities]];
    case 'android-permission':
      return [['Full name', n.name], ['Asked for', upTo(n.maxSdkVersion)]];
    case 'native-import':
      return [['Library', n.library || 'not recorded; Linux programs name only the function'], ['.NET name', n.managedName !== null && n.managedName !== n.entryPoint ? n.managedName : null], ['Called with', n.callingConvention], ['What’s known', n.managedName === null ? 'the program lists it; the library itself wasn’t read' : 'the program declares it; the library itself wasn’t read']];
    case 'external-member':
      return [['Takes', n.parameterTypes.join(', ') || null], ['Gives back', n.returnType && n.returnType !== 'void' ? n.returnType : null], ['Belongs to', n.declaringType ?? (appKind === 'dotnet' ? 'a library outside this program; REA doesn’t say which class' : null)]];
  }
}

/** The tool that packed many files into this one, and how many. */
function packedBy(part: Part): string | null {
  const modules = part.nodes.flatMap((n) => (n.kind === 'module' && n.bundler ? [n.bundler.name] : []));
  const chunks = part.nodes.filter((n) => n.kind === 'bundle-chunk');
  const tools = new Set([...modules, ...chunks.map((n) => n.bundler)]);
  const pieces = Math.max(modules.length, chunks.reduce((sum, n) => sum + n.moduleCount, 0));
  return tools.size ? `${[...tools].join(' and ')}${pieces > 1 ? `, from ${pieces.toLocaleString('en-US')} pieces` : ''}` : null;
}

/** Facts from every node of a part, without repeats. */
export function factsOf(part: Part, appKind: string, reader: Reader = 'REA'): Fact[] {
  const out = new Map<string, string>();
  for (const n of part.nodes) for (const [label, value] of nodeFacts(n, appKind, reader)) {
    if (value === null || value === undefined || value === '' || out.has(label)) continue;
    out.set(label, String(value));
  }
  const packed = packedBy(part);
  if (packed) out.set('Packed by', packed);
  return [...out];
}
