// StudioProject: the contract between the REA adapter, the API, and the UI.
//
// Derived from real `rea-agents@6.4.0` `analyze-javascript-application` output
// (see fixtures/README.md). Every enum value below was observed in a fixture or
// is listed by REA's own CLI schema; nothing is invented. Unknown future values
// from REA must be mapped to the closest "unknown"/"other" member by the adapter.
//
// v0.1 deliberately omits REA's semantic (function-level dataflow) graph. What a message
// handler reaches is read out of it and kept as edges (see EdgeDetails.member and .via).

export const STUDIO_SCHEMA_VERSION = '0.1.0';

// ---------------------------------------------------------------------------
// Evidence

/** How a fact was established. Mirrors REA `evidence.state`. */
export const EVIDENCE_STATES = ['observed', 'inferred', 'unavailable'] as const;
export type EvidenceState = (typeof EVIDENCE_STATES)[number];

/**
 * REA's categorical confidence, strongest first. There is no numeric score:
 * never convert these to percentages. Note that confidence describes REA's
 * certainty about the extracted value, not whether the node kind is correct
 * (e.g. REA marks misclassified `endpoint` values as `exact`).
 */
export const CONFIDENCE_LEVELS = ['exact', 'high', 'medium', 'low', 'unknown'] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

/**
 * Where packed code was written, from the source map the app ships. This is the app's own word for it, and nothing checks
 * it: the code that runs is the packed one.
 */
export interface OriginalPlace {
  /** As its authors kept it, e.g. `app/src/main-process/menu.ts`. Not a file in the app. */
  file: string;
  start: { line: number; column: number };
  end: { line: number; column: number };
  /** The source map in the app that says so. The packed file itself, when the map is written into it. */
  map: string;
}

/** Where a fact points in the analyzed artifact. Paths are relative to the artifact root. */
export type EvidenceLocation =
  | {
      kind: 'source-range';
      file: string;
      start: { line: number; column: number };
      end: { line: number; column: number };
      original?: OriginalPlace;
    }
  | { kind: 'artifact-path'; file: string };

export interface Evidence {
  state: EvidenceState;
  confidence: Confidence;
  /** REA `evidence.authority`. Seen: `artifact-bytes`, `ast-static-analysis`, `static-relationship-inference`. */
  authority: string;
  /** REA `evidence.extractor.operation`, e.g. `map-ipc-transmission`. */
  extractor: string;
  location: EvidenceLocation | null;
  /** REA's per-fact limitations, verbatim. */
  limitations: string[];
}

/**
 * Who asserted a node or edge. REA facts are `rea`. Anything Studio derives on
 * top of REA (e.g. linking `window.api.x()` to a bridge, filtering endpoints)
 * must be `studio-heuristic` so the UI can label it as our interpretation.
 */
export type Origin =
  | { source: 'rea' }
  | { source: 'studio-heuristic'; heuristic: string; basis: string };

// ---------------------------------------------------------------------------
// Coverage and failures

export const COVERAGE_STATUSES = ['complete', 'partial', 'unknown'] as const;
export type CoverageStatus = (typeof COVERAGE_STATUSES)[number];

export interface Coverage {
  status: CoverageStatus;
  truncated: boolean;
  /** Named limits REA reported, e.g. `javascript_analysis_worker_heap_limit_bytes`. */
  limits: { name: string; value: number; unit: string }[];
}

/** REA `analysis_failure` / `application_projection_failure`, minus nested details. */
export interface AnalysisFailure {
  /** Seen: `resource_constraint`. */
  code: string;
  category: string;
  message: string;
  retryable: boolean;
}

/** Finding categories of an Electron/JavaScript app, in display order. */
export const JAVASCRIPT_FINDING_CATEGORIES = [
  'source-files',
  'imports',
  'processes',
  'windows',
  'ipc',
  'bridge-apis',
  'native-addons',
  'endpoints',
  'storage',
  'workers',
] as const;

/** Finding categories of a .NET program (REA managed static analysis, T021), in display order. */
export const DOTNET_FINDING_CATEGORIES = ['types', 'methods', 'native-imports', 'external-apis'] as const;

/** Listed too, after the ones above, when REA read the program's strings (REA 6.7 and later). */
export const DOTNET_STRING_FINDING_CATEGORIES = ['endpoints', 'storage'] as const;

/** Finding categories of a native program (REA with Ghidra, T021), in display order. */
export const NATIVE_FINDING_CATEGORIES = ['functions', 'native-imports', 'endpoints', 'storage'] as const;

/** Finding categories of an Android app (REA with its JADX provider, T021), in display order. */
export const ANDROID_FINDING_CATEGORIES = ['components', 'permissions', 'bridge-apis', 'endpoints', 'storage', 'types', 'methods'] as const;

/**
 * Areas the UI reports on. Each gets a FindingCoverage entry. A project lists only
 * the categories for its kind of app (see the lists above).
 */
/** Finding categories of a browser extension, read by this site alone, in display order. */
export const EXTENSION_FINDING_CATEGORIES = ['processes', 'permissions', 'ipc', 'endpoints', 'storage'] as const;

/** The same for an extension of a code editor. Its commands count as messages: something names one, and something answers. */
export const EDITOR_FINDING_CATEGORIES = ['ipc', 'endpoints', 'storage', 'imports'] as const;

export const FINDING_CATEGORIES = [...JAVASCRIPT_FINDING_CATEGORIES, ...DOTNET_FINDING_CATEGORIES, 'functions', 'components', 'permissions'] as const;
export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

/**
 * "Not found" and "absent" are different claims.
 * - `found`: at least one item.
 * - `not-found`: nothing was found. This is NOT evidence of absence; REA states
 *   that missing static findings never establish absence.
 * - `confirmed-absent`: absence was positively established. REA 6.4.0 static
 *   analysis never establishes this; reserved for future evidence sources.
 */
export type FindingStatus = 'found' | 'not-found' | 'confirmed-absent';

export interface FindingCoverage {
  category: FindingCategory;
  status: FindingStatus;
  count: number;
  /** Items REA saw but could not resolve, e.g. IPC calls with a variable channel. */
  unresolvedCount: number;
  /** Coverage of the analysis that would have produced these findings. */
  coverage: CoverageStatus;
  /** Short human-readable reasons, e.g. "7 IPC operations use dynamic channel names". */
  notes: string[];
}

// ---------------------------------------------------------------------------
// Nodes

interface NodeBase<K extends string> {
  /** REA `node_id`, or a Studio id for deduplicated/heuristic nodes. */
  id: string;
  kind: K;
  label: string;
  /** One entry per REA observation backing this node. */
  evidence: Evidence[];
  origin: Origin;
}

/**
 * The package.json(s) in the artifact. In a native program or an Android app, in maps made without REA: a library whose
 * code is inside, by the marks or the class names it leaves.
 */
export interface PackageNode extends NodeBase<'package'> {
  name: string;
  version: string | null;
  /** Empty for a library inside a native program or an Android app. */
  path: string;
  main: string | null;
  /** Android: how many classes of this library are inside. Only in maps made without REA. */
  classes?: number;
}

/** A shipped file (REA `javascript-asset` / `artifact`). */
export interface FileNode extends NodeBase<'file'> {
  path: string;
  /** Seen: javascript, html, json, package-json. Source maps and native add-ons have their own kinds. */
  fileKind: 'javascript' | 'html' | 'json' | 'package-json' | 'other';
  bytes: number | null;
  parseStatus: 'complete' | 'partial' | null;
  /** Set when REA dropped this file's relationships (e.g. shared result budget). */
  analysisIssue: AnalysisFailure | null;
  /** Scripts and pages: a short mark of the text, the same for the same text. Only in maps made without REA. */
  print?: string;
  /**
   * Android: the language of the app's own code in this file, when that's not one of Android's: `JavaScript` for React
   * Native, `Dart` for Flutter, `C#` for Unity and .NET. Only its texts were read. Only in maps made without REA.
   */
  ownCode?: string;
  /** Android's machine code: what it borrows, as for `native-addon`. */
  borrows?: Record<string, string[]>;
}

/**
 * An original source file recovered from a source map (REA `source-module`),
 * e.g. `app/src/ui/history/compare.tsx`. Distinct from what actually ships:
 * REA 6.4.0 gives these no import edges of their own.
 */
export interface SourceFileNode extends NodeBase<'source-file'> {
  /** Resolved path, e.g. `app/src/ui/history/compare.tsx`. */
  path: string;
  /** Name as written in the map, e.g. `webpack:///./app/src/ui/history/compare.tsx`. */
  originalName: string;
  sourceMapPath: string;
  contentAvailable: boolean;
  /** How many lines its text has. Only in maps made without REA, and like `print` only when the map has the text. */
  lines?: number;
  /** A short mark of its text, the same for the same text. Two versions of an app can so be told apart file by file. */
  print?: string;
}

/** A source map file or reference (REA `source-map`). */
export interface SourceMapNode extends NodeBase<'source-map'> {
  path: string | null;
  /** `false` when a bundle references a map that isn't shipped. */
  available: boolean;
}

/** A JS module as shipped or as recovered from a bundle (REA `javascript-module`, role `source-module`). */
export interface ModuleNode extends NodeBase<'module'> {
  path: string;
  format: 'esm' | 'commonjs' | 'unknown';
  exportNames: string[];
  /** Present when the module was recovered from inside a bundle chunk. */
  bundler: { name: string; runtime: string; moduleKey: string } | null;
}

/**
 * Something imported by specifier that isn't a file in the artifact
 * (e.g. `electron`, `fs`, `node:path`). Deduplicated by specifier: REA emits
 * one node per import site; their evidence is merged here.
 */
export interface ExternalModuleNode extends NodeBase<'external-module'> {
  specifier: string;
  resolution: 'external' | 'not-found' | 'unresolved';
}

/** A bundler chunk (REA `javascript-chunk`). */
export interface BundleChunkNode extends NodeBase<'bundle-chunk'> {
  path: string;
  /** Seen: `webpack`, `esbuild`. */
  bundler: string;
  runtime: string;
  chunkKeys: string[];
  moduleCount: number;
}

/** An Electron process entrypoint (REA `electron-main` / `electron-renderer` / `electron-preload` / `electron-utility`). */
export interface ProcessNode extends NodeBase<'process'> {
  /**
   * `utility`: a helper process the main process starts with `utilityProcess.fork`. Of a browser extension, `main` is
   * what it runs in the background, `renderer` a page of its own, and `content-script` what it puts into websites.
   */
  role: 'main' | 'renderer' | 'preload' | 'utility' | 'content-script';
  /** Browser extensions: the websites that a script is put into, as patterns, and when. `asked`: whenever its own code says so. */
  runs?: { on: string[]; except: string[]; when: 'start' | 'end' | 'idle' | 'asked'; /** In frames inside a page too. */ isInFrames: boolean; /** Among the page's own scripts. */ isInPage: boolean };
  /** File the process starts from, relative to the artifact root. When REA couldn't tell which file, the path or expression as written. */
  path: string;
  declaredPath: string;
  /** e.g. `package.json:main`, `html-script-entrypoint`, `BrowserWindow:webPreferences.preload`, `call:utilityProcess.fork`. */
  mechanism: string;
}

export interface WebPreference {
  name: string;
  /** Seen: `literal`. */
  status: string;
  value: string | number | boolean | null;
  expression: string | null;
}

/** A `new BrowserWindow(...)` site (REA `browser-window`). */
export interface WindowNode extends NodeBase<'window'> {
  sourcePath: string;
  webPreferences: WebPreference[];
  preloadPath: string | null;
}

/** `contextBridge.exposeInMainWorld(apiKey, {...})` (REA `context-bridge-api`). */
export interface BridgeApiNode extends NodeBase<'bridge-api'> {
  apiKey: string | null;
  world: string;
  members: string[];
  unknownMemberCount: number;
  /** All of its functions, when REA didn't get them all and this site's own reading of the code did (origin `code-reading`). */
  readMembers?: string[];
}

export type IpcSide = 'main' | 'renderer';
/** Seen: send, send-sync, invoke, on, handle. */
export type IpcOperation = 'send' | 'send-sync' | 'invoke' | 'on' | 'handle';
/**
 * The call the code makes when `operation` only names its nearest relative: `once` is an `on` that runs one time,
 * `handle-once` a `handle` that answers one time, `post-message` a `send` that can pass ports along. `send-to-host` is
 * a `send` too, but to the page that embeds this one, never to the main process. `to-website` goes to what a browser
 * extension has put into a website.
 */
export type IpcVariant = 'once' | 'handle-once' | 'post-message' | 'send-to-host' | 'to-website';
export type ChannelResolution = 'literal' | 'dynamic';

/**
 * On a message or a setting whose name REA couldn't read: the code gets the name from its callers, and those were found
 * (origin `code-reading`). Each has a node of its own, so this one says nothing more.
 */
export interface NamedByCallers { heuristic: string; basis: string; names: number }

/** An IPC channel (REA `ipc-channel`). `channel` is null when its name is a runtime value. */
export interface IpcChannelNode extends NodeBase<'ipc-channel'> {
  /** Extensions of a code editor: it's a command, which people pick and code can start. */
  isCommand?: true;
  channel: string | null;
  /** Source text of the channel argument when dynamic, e.g. `e`. */
  channelExpression: string | null;
  resolution: ChannelResolution;
  usages: { side: IpcSide; operation: IpcOperation; variant?: IpcVariant }[];
  namedByCallers?: NamedByCallers;
}

/** An `ipcMain.handle/on` or `ipcRenderer.on` registration (REA `ipc-handler`). */
export interface IpcHandlerNode extends NodeBase<'ipc-handler'> {
  /** It's what a command runs. */
  isCommand?: true;
  side: IpcSide;
  operation: IpcOperation;
  variant?: IpcVariant;
  channel: string | null;
  channelExpression: string | null;
  /** Seen: `inline-function`, `identifier`. */
  handlerKind: string;
  namedByCallers?: NamedByCallers;
}

/** A shipped `.node` binary (REA `native-addon`). */
export interface NativeAddonNode extends NodeBase<'native-addon'> {
  path: string;
  bytes: number | null;
  /** Functions the app's JavaScript takes from it by name (REA `native-export`). Not read from the add-on itself. */
  requestedMembers?: string[];
  /** What it borrows from the system and other files, by library. The name is empty where the file doesn't say which. Read by this site, when it had the file. */
  borrows?: Record<string, string[]>;
  /** A short mark that's the same for the same bytes, to tell versions apart. Read by this site, when it had the file. */
  print?: string;
}

/**
 * A candidate network endpoint or route (REA `endpoint`). Unfiltered REA 6.4.0
 * output is mostly false positives (2 of 89 real in GitHub Desktop); any
 * filtering is a studio-heuristic concern, not part of this node.
 */
export interface EndpointNode extends NodeBase<'endpoint'> {
  endpointKind: 'network' | 'route';
  value: string;
  /** How it was found, e.g. `call:fetch`, `call:request`, `call:XA.CODES.get`. */
  mechanism: string;
  /**
   * Studio's verdict on whether this REA candidate is a real network endpoint (T012).
   * A Studio inference on top of REA's fact: the node, its value and evidence stay as REA
   * reported them. Absent = not assessed; unassessed candidates must stay visible.
   */
  assessment?: EndpointAssessment;
}

export interface EndpointAssessment {
  verdict: 'plausible' | 'unlikely';
  /** Heuristic name, e.g. `endpoint-shape`. */
  heuristic: string;
  /** Human-readable reason, e.g. "An https:// URL passed to fetch". */
  basis: string;
}

/** A persisted key (REA `storage`), or a file name or registry path found among a program's strings. */
export interface StorageNode extends NodeBase<'storage'> {
  /** Seen: `local-storage`, `sqlite`, `shared-preferences`, `file`, `registry`. `settings-file`: a package such as electron-store. */
  storageKind: string;
  name: string | null;
  mechanism: string;
  /** Android: the tables that the app's code makes in this database. Only in maps made without REA. */
  tables?: string[];
  namedByCallers?: NamedByCallers;
}

/**
 * A `new Worker(...)` site (REA `worker`) or a service worker a page registers (REA `service-worker`).
 * The `loads` edge to it says which: `details.linkKind` is `worker` or `service-worker`.
 */
export interface WorkerNode extends NodeBase<'worker'> {
  expression: string | null;
  resolvedPath: string | null;
}

/** Why the code names a link scheme, in REA's words. */
export type LinkSchemeRole =
  /** `app.setAsDefaultProtocolClient`: the computer opens this app for such links. */
  | 'os-default-client'
  /** `protocol.handle` and its older relatives: the app serves these addresses to its own pages. */
  | 'handler'
  /** The app steps in for an existing scheme such as `https`. */
  | 'interceptor'
  /** `protocol.registerSchemesAsPrivileged`: the app gives the scheme extra rights in its pages. */
  | 'privileged-scheme';

/**
 * A kind of link the app registers for itself, such as `notes://` (REA `url-scheme`). REA sees the call in the code;
 * whether it runs, and whether the system goes along with it, isn't known.
 */
export interface LinkSchemeNode extends NodeBase<'link-scheme'> {
  /** The name in front of `://`, e.g. `notes`. Empty when the code works it out while running; see `schemeExpression`. */
  scheme: string;
  /** Source text of the scheme when it isn't written out, e.g. `SCHEME`. */
  schemeExpression?: string | null;
  roles?: LinkSchemeRole[];
}

// ---------------------------------------------------------------------------
// .NET nodes (T021). From REA's managed static analysis: `inspect_managed_*` plus
// `project_managed_application_graph`. Nothing here loads or runs the assembly.

/** A managed assembly and its module (REA `managed-assembly` + `managed-module`). */
export interface AssemblyNode extends NodeBase<'assembly'> {
  name: string;
  version: string | null;
  /** Module file name, e.g. `TinyNotes.exe`. */
  moduleName: string | null;
  /** Module version id; identifies this exact build. */
  mvid: string | null;
  /** e.g. `anycpu`, `x86`, `x64`. */
  architecture: string | null;
  /** CLR metadata version, e.g. `v4.0.30319`. */
  runtimeVersion: string | null;
  /** The .NET it was made for, e.g. `.NET 8.0` or `.NET Framework 4.7.2`. Only in maps made without REA. */
  framework?: string | null;
  ilOnly: boolean | null;
  /** `Type.Method` of the entry point, when it's a method in this assembly. */
  entryPoint: string | null;
  references: { name: string; version: string | null }[];
  resources: { name: string; bytes: number | null; embedded: boolean }[];
}

/** A type defined in the assembly (REA `managed-type`). */
export interface ManagedTypeNode extends NodeBase<'managed-type'> {
  fullName: string;
  namespace: string;
  name: string;
  /** Studio name-pattern heuristic: angle-bracket names such as `<Module>` or `<PushAsync>d__0`. */
  compilerGenerated: boolean;
  /** Field names, from REA `managed-field` nodes (not drawn as nodes of their own). */
  fields: string[];
  /** The class it builds on, e.g. `System.Windows.Window`. Only in maps made without REA, and only when that's not plain `System.Object`. */
  extends?: string | null;
  // Android, and only in maps made without REA:
  /** The file it was written in, as the app itself says, e.g. `NotesRepository.kt`. */
  sourceFile?: string;
  /** The app's own `Application` class: its code runs before any part of the app does. */
  runsFirst?: true;
  /** Its name was cut to a letter or two when the app was built, so it says nothing. */
  renamed?: true;
}

/** A method defined in the assembly (REA `managed-method`, plus its `managed-native-implementation` if any). */
export interface ManagedMethodNode extends NodeBase<'managed-method'> {
  declaringType: string;
  name: string;
  /** IL body size in bytes; null for P/Invoke declarations, which have no body. */
  ilSize: number | null;
  /** Declared as a P/Invoke into native code; see the `imports` edge to its `native-import`. */
  pinvoke: boolean;
  entryPoint: boolean;
  /** Of a library: other programs can call it. Only in maps made without REA. */
  exported?: true;
}

/** A P/Invoke declaration: managed code calling a native library (REA `managed-pinvoke-import`). */
export interface NativeImportNode extends NodeBase<'native-import'> {
  /**
   * e.g. `user32.dll`. REA proves the declaration only, not that the library or export exists.
   * Empty for ELF programs, whose imports name only the symbol (the dynamic linker picks the library).
   */
  library: string;
  /** Native export name, e.g. `MessageBoxW` or `seal_note`. */
  entryPoint: string;
  /** .NET: the managed method that declares it (e.g. `SealNote`); null for a native program's own imports. */
  managedName: string | null;
  /** e.g. `winapi`, `cdecl`. */
  callingConvention: string | null;
  charSet: string | null;
}

/** A function in a native program, as Ghidra analyzed it through REA (T021). Import thunks are folded into their import. */
export interface NativeFunctionNode extends NodeBase<'native-function'> {
  /** Entry address, e.g. `0x1400016a0`. */
  address: string;
  /** Symbol name, or Ghidra's `FUN_<address>` when the binary has no symbol. */
  name: string;
  /** Studio symbol-name heuristic (`entry`, or a C runtime start symbol); not a verified header entry address. */
  entryPoint: boolean;
  /** Texts its code names, the ones that say the most first. In a program without names they're the best clue there is. Only in maps made without REA. */
  texts?: string[];
  /** Why this is probably where the program's own code starts, when no name says so. Only in maps made without REA. */
  startsHere?: string;
  /** Go: the package it's in, e.g. `net/http`. Its name then starts with the last part: `http.Client.Do`. Only in maps made without REA. */
  package?: string;
  /** Of a library: other programs can call it. Only in maps made without REA. */
  exported?: true;
}

/**
 * A member outside the assembly that its code calls (a CIL `call`/`callvirt`/`newobj`
 * target from REA `inspect_managed_members.call_edges`). Members of different types are
 * different nodes, even with the same name and signature. For Android, a network function
 * a method uses, with the type as part of `name`.
 */
export interface ExternalMemberNode extends NodeBase<'external-member'> {
  /**
   * .NET: the type the member belongs to, e.g. `System.IO.File`, in REA's words. Generic types end in a backtick and
   * their number of type arguments. Null when REA couldn't tell; absent before REA 6.7, which gave only names.
   */
  declaringType?: string | null;
  name: string;
  parameterTypes: string[];
  returnType: string | null;
  /** Android: what of the phone it uses, e.g. `camera` or `location`. Only in maps made without REA. */
  feature?: string;
  /** .NET: the assembly it's in, e.g. `Newtonsoft.Json`. Absent for what's part of .NET itself. Only in maps made without REA. */
  library?: string;
}

// ---------------------------------------------------------------------------
// Android nodes (T021). From REA's JADX provider (`inspect_android_package` and friends); the APK is
// never installed or run. Java classes and methods use `managed-type` / `managed-method`.

/** An activity, service, broadcast receiver or content provider declared in AndroidManifest.xml. */
export interface AndroidComponentNode extends NodeBase<'android-component'> {
  componentType: 'activity' | 'service' | 'receiver' | 'provider';
  /** Fully qualified class name, e.g. `com.example.app.SyncService`. */
  className: string;
  /** What people see it called, from `android:label`. Only in maps made without REA. */
  title?: string;
  /** `android:exported`: other apps may start it. Null when the manifest doesn't say. */
  exported: boolean | null;
  /** Intent filter actions, e.g. `android.intent.action.BOOT_COMPLETED`. */
  intentActions: string[];
  /** Content provider authorities. */
  authorities: string | null;
  /** The home-screen entry (MAIN + LAUNCHER). */
  launcher: boolean;
  /**
   * The permission another app needs to use this component, from `android:permission` on it or on the whole application.
   * Null when the manifest asks for none. Absent when that isn't known, or when a content provider asks for different
   * permissions to read and to write.
   */
  permission?: string | null;
  /**
   * What the component says it opens, from the `<data>` in its intent filters: hosts (`https://markusfisch.de`), schemes
   * without a host (`tel:`) and file types (`image/*`). Paths are left out.
   */
  opens?: string[];
  /**
   * Other ways into it (`<activity-alias>`), each with a name and rules of its own: a screen that's closed to other apps
   * can be open under one of these. Only in maps made without REA; in REA's, their actions are among the component's own.
   */
  aliases?: { name: string; title?: string; exported: boolean | null; permission: string | null; launcher: boolean; intentActions: string[]; opens: string[] }[];
}

/** A permission the app requests (`<uses-permission>`). */
export interface AndroidPermissionNode extends NodeBase<'android-permission'> {
  /** e.g. `android.permission.INTERNET`. */
  name: string;
  /** The last Android version (API level) the app asks on, from `android:maxSdkVersion`; null when it asks on every version. */
  maxSdkVersion?: number | null;
}

/** What a browser extension asks the browser for in its manifest: a feature such as `cookies`, or websites. Only in maps made without REA. */
export interface BrowserPermissionNode extends NodeBase<'browser-permission'> {
  /** `tabs`, or a pattern such as `*://*.example.com/*`. */
  name: string;
  /** It names websites that the extension may read and change. */
  isHost: boolean;
  /** The extension asks for it later, if at all. */
  isOptional: boolean;
}

/** What a browser extension's manifest says besides what has a place on the map. */
export interface ExtensionInfo {
  /** Which way of writing extensions it follows: 2 or 3. */
  manifest: number;
  /** Websites, as patterns, and other extensions that may send it messages. */
  callers: string[];
  /** What its own pages may load and run, where it says so. */
  policy: string | null;
  /** Where the browser looks for newer versions. */
  updates: string | null;
}

/** What an extension of a code editor says of itself in its package.json, besides what's on the map. */
export interface EditorInfo {
  /** The versions of the editor that it's for: `^1.90.0`. */
  engine: string;
  /** The file that it's meant to start from, when that isn't there. */
  lost?: string;
  /** When the editor starts it, in the editor's own words: `onLanguage:python`. `*` is whenever the editor itself starts. */
  starts: string[];
  /** The commands it offers, which are `ipc-channel` nodes by their id, and what people pick them by. */
  commands: { id: string; title: string }[];
  /** What else it adds: `themes`, `languages`, and what they're called. */
  brings: { kind: string; names: string[] }[];
  /** The names of its settings. */
  settings: string[];
  /** Other extensions that it needs, and those that are installed with it. */
  needs: string[];
  pack: string[];
  /** Whether it runs in folders that somebody hasn't said they trust. Null when it doesn't say, and then it doesn't. */
  untrusted: 'yes' | 'limited' | 'no' | null;
  /** The command that's run when it's removed. */
  uninstall: string | null;
}

/** What a package for npm says of itself in its package.json, besides what's on the map. */
export interface NpmInfo {
  /**
   * What npm runs when somebody installs it, if they let it, with other scripts of its package.json written out. `as`: what
   * it says there, when that's something else: `npm run setup`. `files`: the scripts of its own in there. `isNpms`: npm does
   * it by itself, because there's something to compile. `loads`: other scripts of its own that run then. `unread`: what's part
   * of it and couldn't be read. `isCalm`: every bit of it was read, and nothing in there gets at anything outside.
   */
  installs: { when: 'preinstall' | 'install' | 'postinstall'; command: string; as?: string; files: string[]; loads?: string[]; unread?: string[]; isCalm?: true; isNpms?: true }[];
  /** The commands it adds, with their files. */
  commands: { name: string; file: string }[];
  /** What other code gets when it asks for the package (`.`) or for a part of it (`./promises`). `others`: the same for browsers, or in another form. */
  entries: { name: string; file: string; others?: string[] }[];
  /** Other packages: installed together with it, nice to have, and expected from whoever uses it. */
  needs: string[];
  optional: string[];
  peers: string[];
  /** Those of them that npm gets from somewhere else than its own registry, with where that is. */
  elsewhere?: { name: string; from: string }[];
  /** The name that npm put it under, where that isn't its own. */
  installedAs?: string;
}

/** Part of the artifact REA could not analyze (REA `unknown`). Shown so gaps are visible. */
export interface AnalysisGapNode extends NodeBase<'analysis-gap'> {
  path: string;
  operation: string;
  failure: AnalysisFailure | null;
}

export type StudioNode =
  | PackageNode
  | FileNode
  | SourceFileNode
  | SourceMapNode
  | ModuleNode
  | ExternalModuleNode
  | BundleChunkNode
  | ProcessNode
  | WindowNode
  | BridgeApiNode
  | IpcChannelNode
  | IpcHandlerNode
  | NativeAddonNode
  | EndpointNode
  | StorageNode
  | WorkerNode
  | LinkSchemeNode
  | AssemblyNode
  | ManagedTypeNode
  | ManagedMethodNode
  | NativeImportNode
  | ExternalMemberNode
  | NativeFunctionNode
  | AndroidComponentNode
  | AndroidPermissionNode
  | BrowserPermissionNode
  | AnalysisGapNode;

export type StudioNodeKind = StudioNode['kind'];

export const NODE_KINDS = [
  'package',
  'file',
  'source-file',
  'source-map',
  'module',
  'external-module',
  'bundle-chunk',
  'process',
  'window',
  'bridge-api',
  'ipc-channel',
  'ipc-handler',
  'native-addon',
  'endpoint',
  'storage',
  'worker',
  'link-scheme',
  'assembly',
  'managed-type',
  'managed-method',
  'native-import',
  'external-member',
  'native-function',
  'android-component',
  'android-permission',
  'browser-permission',
  'analysis-gap',
] as const satisfies readonly StudioNodeKind[];

// Compile-time check that NODE_KINDS lists every StudioNode kind.
type MissingNodeKinds = Exclude<StudioNodeKind, (typeof NODE_KINDS)[number]>;
const nodeKindsComplete: [MissingNodeKinds] extends [never] ? true : MissingNodeKinds = true;
void nodeKindsComplete;

// ---------------------------------------------------------------------------
// Edges

/** REA relation names, kept verbatim. */
export const RELATIONS = [
  'contains',
  'imports',
  'exposes',
  'loads',
  'maps_to',
  'invokes',
  'sends',
  'handles',
  'calls',
  'persists_to',
  /** Android: a class's code refers to another class (REA `trace_android_references`). */
  'references',
] as const;
export type Relation = (typeof RELATIONS)[number];

/** Relation-specific facts copied from REA edge properties. All optional. */
export interface EdgeDetails {
  // imports / exposes
  specifier?: string | null;
  /** e.g. `require`, `import`, `re-export`, `export`, `commonjs-export`. */
  linkKind?: string;
  importedName?: string | null;
  exportedName?: string | null;
  resolutionStatus?: 'resolved' | 'external' | 'not-found' | null;
  // IPC
  channel?: string | null;
  channelExpression?: string | null;
  channelResolution?: ChannelResolution;
  side?: IpcSide;
  operation?: IpcOperation;
  variant?: IpcVariant;
  /** How REA paired sender and handler, e.g. `unique-exact-literal-channel`. */
  pairingBasis?: string;
  // calls / persists_to / loads. For .NET calls: the CIL opcode (`call`, `callvirt`, `newobj`).
  mechanism?: string;
  /** .NET calls: how many call sites the drawn edge stands for. */
  callSites?: number;
  /**
   * Android: what has to happen before the call is made, when it's in code that waits: `tap`, `long press`, `choice` (an
   * entry of a menu or a button of a dialog), `switch`, `touch`, or `later` for anything else.
   */
  when?: string;
  /** .NET: the event a method was handed to, to be called later: `Click` for `save.Click += Save_Click`. Its `mechanism` has `ldftn`. */
  event?: string;
  // What a message handler reaches (origin `handler-reach`): ipc-handler --calls--> something outside the app's own code.
  /**
   * What is used of the module, as written after its name: `writeFileSync`, `promises.readFile`, `app.getPath`. Absent
   * when it's the module itself. For something a call gave back, only what is used of that: `kill` after
   * `const child = spawn(file)`. The module has no `kill`; the link's `basis` names the call.
   */
  member?: string;
  /**
   * The app's own functions on the way from the handler, in calling order, each with the place it is written. Empty
   * when the handler's own code does it. A handler registered by name (`ipcMain.handle('save', saveNote)`) starts with
   * that function; one written in place isn't listed.
   */
  via?: { name: string | null; file: string; line: number }[];
}

export interface StudioEdge {
  /** REA `edge_id`, or a Studio id for heuristic edges. */
  id: string;
  source: string;
  target: string;
  relation: Relation;
  evidence: Evidence;
  origin: Origin;
  details: EdgeDetails;
}

// ---------------------------------------------------------------------------
// Project

/** What an app's package.json says about it, in its authors' words. Nothing checks it. */
export interface AboutTarget {
  /** The name people know, e.g. `GitHub Desktop` for the package `desktop`. */
  productName?: string;
  description?: string;
  author?: string;
  license?: string;
}

export interface TargetInfo {
  /** Package name when known, else the artifact's file/directory name. */
  name: string;
  about?: AboutTarget;
  /** Native programs and Android apps: the language or tool that made it, as far as the file shows, e.g. `Go 1.22.3` or `Flutter`. Only in maps made without REA. */
  madeWith?: string;
  /** Electron apps that came as a folder: the Electron they run on, from the program itself. `path`: which file in the folder that is. */
  runsOn?: { electron: string; chromium: string; path?: string };
  /** Linux programs: the libraries it says it can't start without, e.g. `libcurl.so.4`. Only in maps made without REA. */
  needs?: string[];
  /** Of a library: the names of everything it offers other programs, also of what there's no node for. Only in maps made without REA. */
  offers?: string[];
  version: string | null;
  /** REA file digest for shipped artifacts; capture evidence identity for `url` targets, which have no single file digest. */
  sha256: string;
  /**
   * Extracted app directory or shipped ASAR archive, matching REA's artifact format; `pe` for a
   * Windows program (.NET or native) executable or DLL; `elf` for a Linux program or shared library;
   * `macho` for a macOS program; `apk` for an Android package; `url` for a website captured through a browser;
   * `crx` for a browser extension's package, whether that's a .crx, an .xpi or a ZIP; `vsix` for one of a code editor.
   */
  format: 'asar' | 'directory' | 'pe' | 'elf' | 'macho' | 'apk' | 'url' | 'crx' | 'vsix';
  /**
   * `electron` when something in it only makes sense in Electron: the app's code imports `electron`, opens a window, sets
   * up a bridge, uses messages or has a preload script, or it's an .asar archive with a page or start file. Otherwise
   * `javascript`: a `main` in package.json or an HTML page is common to Node programs and websites too.
   * `dotnet` for managed PE/CLI programs; `native` for machine-code programs; `android` for an
   * APK; `web` for a website (T021); `extension` for an extension of a browser, `editor-extension` for one of VS Code or an editor like it,
   * `npm-package` for one that npm installs.
   */
  appKind: 'electron' | 'javascript' | 'dotnet' | 'web' | 'native' | 'android' | 'extension' | 'editor-extension' | 'npm-package';
}

export interface AnalysisInfo {
  engine: {
    /** `rea-for-web`: a first look, made by this site's own reader from an Electron app's files. REA hasn't seen the app. */
    package: 'rea-agents' | 'rea-for-web';
    version: string;
    /** e.g. `analyze_javascript_application`. */
    operation: string;
  };
  /** REA `evidence_id` of the full result this project was built from. */
  reaEvidenceId: string;
  coverage: Coverage;
  /** REA top-level limitations, deduplicated, verbatim. */
  limitations: string[];
  statistics: {
    relevantFiles: number;
    parsedJavascriptFiles: number;
    parseFailures: number;
    findings: number;
  };
  /** Files whose relationships REA dropped; see FileNode.analysisIssue. */
  filesWithAnalysisIssues: number;
  /** Parts of REA's output intentionally left out of this project. `managed-fields` are listed on their type instead. */
  omitted: ('semantic-graph' | 'export-shape-nodes' | 'managed-fields')[];
  /** Kinds of which there were more than a map holds. Only in maps made without REA. */
  shortened?: ('packages' | 'files' | 'sources' | 'messages')[];
}

/** REA `summary.ipc`, renamed. Lets the UI explain IPC gaps. */
export interface IpcSummary {
  operations: number;
  literalChannels: number;
  dynamicChannelOperations: number;
  rendererTransmissions: number;
  rendererListeners: number;
  mainHandlers: number;
  pairedRendererTransmissions: number;
  ambiguousRendererTransmissions: number;
  unpairedLiteralRendererTransmissions: number;
}

/**
 * A piece of the app's own code, kept so that a claim can be checked on the spot. Exact text from a file the app ships,
 * with every line end as `\n`. The app's code is untrusted: show it as text, and never run it.
 */
export interface CodeExcerpt {
  file: string;
  /** The source map it comes from, for code as its authors wrote it. `file` is then an `OriginalPlace`'s, not one in the app. */
  map?: string;
  /** Where `text` starts, counted the way evidence is: lines from 1, columns from 0. */
  line: number;
  /** Above 0 only in lines too long to keep whole, as in minified code. */
  column: number;
  text: string;
  /** The last line goes on in the file. */
  cut?: true;
}

/**
 * Something an installer does besides putting the app's files in their place, as its own script, tables or settings have it.
 * Variables stand for folders the way the installer writes them, such as `$INSTDIR` or `{app}`.
 */
export type InstallerAct = {
  /** Whoever installs it is asked first, by a box to tick. */
  isChoice?: true;
} & (
  /** A value it writes into the Windows registry. `name` is empty for the value of the key itself. */
  | { act: 'registry'; key: string; name: string; value: string }
  /** A program or a command that it starts. */
  | { act: 'runs'; command: string; when: 'installing' | 'removing' }
  /** A script that the system's own tool runs, with all rights: `postinst` of a Debian package. */
  | { act: 'script'; name: string; text: string; when: 'installing' | 'removing'; /** It runs with the rights of whoever installs it. Others run as the administrator. */ asUser?: true }
  /** A program that the system keeps running. `isAutomatic`: the system starts it by itself. */
  | { act: 'service'; name: string; command: string; isAutomatic: boolean }
  /** A shortcut or a menu entry. */
  | { act: 'shortcut'; at: string; to: string }
  /** A variable of the system or the user, such as PATH. */
  | { act: 'variable'; name: string; value: string }
  /** A file outside the app's own folder, where it means something to the system. */
  | { act: 'file'; path: string }
  /** Something it registers the app for, in words of the package's own list: a kind of link, a file type, starting with the system. */
  | { act: 'registers'; what: 'link' | 'file-type' | 'start-up'; name: string }
);

/** What the app came in, when that was an installer or a package. */
export interface Installer {
  /** The file that was picked, such as `Notes-Setup-1.0.0.exe`. */
  file: string;
  /** Whose rights it needs. Null where it doesn't say. */
  rights: 'administrator' | 'user' | null;
  acts: InstallerAct[];
  /** How many more there were than a map holds. */
  more?: number;
}

export interface StudioProject {
  schemaVersion: typeof STUDIO_SCHEMA_VERSION;
  /** Equals target.sha256. */
  id: string;
  target: TargetInfo;
  analysis: AnalysisInfo;
  findings: FindingCoverage[];
  ipcSummary: IpcSummary;
  nodes: StudioNode[];
  edges: StudioEdge[];
  /** Code behind the evidence, sorted by place. Absent when the app's files weren't at hand, or aren't text. */
  excerpts?: CodeExcerpt[];
  /**
   * Electron and Android: everything that was shipped, most of which is no part of the map. A folder with very many
   * files is one entry that ends in a slash and says how many. Listed by this site, when it had the app.
   */
  contents?: { path: string; bytes: number; files?: number }[];
  /** The same for the rest of the folder that a desktop app came in, by the place in that folder. */
  around?: { path: string; bytes: number; files?: number }[];
  /** What the app's installer does with a computer. Only in maps made without REA, of apps that were taken out of one. */
  installer?: Installer;
  /** Browser extensions: what the manifest says besides what's on the map. */
  extension?: ExtensionInfo;
  /** Extensions of a code editor: what they say of themselves besides what's on the map. */
  editor?: EditorInfo;
  /** Packages for npm: what they say of themselves besides what's on the map. */
  npm?: NpmInfo;
  /** What those two lists leave out: how many files whose names sound like somebody's secrets, and whether there was more than a list holds. */
  unlisted?: { hushed?: number; isCut?: true };
}
