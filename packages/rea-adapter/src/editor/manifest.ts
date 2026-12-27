// What an extension of VS Code, or of an editor like it, says about itself in its package.json: when it starts, which
// commands and other things it adds, and what it needs. There's nothing in it about what it may do: it may do all of it.

export interface OfferedCommand { id: string; /** The way the list of all commands has it: `Notes: Save`. */ title: string }
/** Other things it adds to the editor: `themes`, `languages`, and what they're called. */
export interface Brings { kind: string; names: string[] }
export interface EditorManifest {
  /** `publisher.name`, which no other extension has. */
  id: string;
  name: string;
  version: string | null;
  description: string | null;
  author: string | null;
  homepage: string | null;
  /** The versions of the editor that it's for: `^1.90.0`. */
  engine: string;
  /** When the editor starts it, in its own words: `onLanguage:python`. `*` is whenever the editor itself starts. */
  starts: string[];
  /** The file it starts from, on a computer and in a browser. Null for one that brings no code. */
  main: string | null;
  browser: string | null;
  commands: OfferedCommand[];
  brings: Brings[];
  settings: string[];
  /** Other extensions that it doesn't work without, and those that come with it. */
  needs: string[];
  pack: string[];
  /** Whether it runs in folders that somebody hasn't said they trust. Null when it says nothing, and then it doesn't. */
  untrusted: 'yes' | 'limited' | 'no' | null;
  /** The command that's run when it's removed. */
  uninstall: string | null;
}

type Loose = Record<string, unknown>;
const object = (v: unknown): Loose => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Loose) : {});
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && x !== '');
/** Some parts can be a single thing or a list of them. */
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v : [v]).map(object).filter((x) => Object.keys(x).length > 0);
const parse = (json: string | null): Loose => { try { return object(JSON.parse((json ?? '').replace(/^\ufeff/u, ''))); } catch { return {}; } };
/** Lists in there can be as long as somebody likes. */
const MOST = 3_000;

/** What each of these is called in there. */
const NAMED: [kind: string, name: (x: Loose) => string | null][] = [
  ['themes', (x) => text(x['label'])], ['iconThemes', (x) => text(x['label'])], ['productIconThemes', (x) => text(x['label'])], ['languages', (x) => texts(x['aliases'])[0] ?? text(x['id'])], ['grammars', (x) => text(x['language']) ?? text(x['scopeName'])],
  ['snippets', (x) => text(x['language'])], ['debuggers', (x) => text(x['label']) ?? text(x['type'])], ['taskDefinitions', (x) => text(x['type'])], ['customEditors', (x) => text(x['displayName'])], ['notebooks', (x) => text(x['displayName'])],
  ['authentication', (x) => text(x['label'])], ['chatParticipants', (x) => text(x['fullName']) ?? text(x['name'])], ['languageModelTools', (x) => text(x['displayName']) ?? text(x['name'])], ['mcpServerDefinitionProviders', (x) => text(x['label'])],
  ['walkthroughs', (x) => text(x['title'])], ['localizations', (x) => text(x['languageName']) ?? text(x['languageId'])], ['keybindings', (x) => text(x['command'])],
];

/** Null when it's the package.json of something else. `read`: gives the text of a file next to it. */
export async function readEditorManifest(json: string, read: (path: string) => Promise<string | null>): Promise<EditorManifest | null> {
  const m = parse(json);
  const engine = text(object(m['engines'])['vscode']);
  const name = text(m['name']);
  if (engine === null || name === null) return null;
  // `%command.save%`: what people read is in a file next to it, once for each language.
  const words = /"%[\w.-]+%"/u.test(json) ? parse(await read('package.nls.json')) : {};
  const said = (v: unknown): string | null => { const given = text(v); const key = given === null ? null : /^%([^%]+)%$/u.exec(given)?.[1]; return key ? text(words[key]) ?? text(object(words[key])['message']) : given; };
  const contributes = object(m['contributes']);
  const views = Object.values(object(contributes['views'])).flatMap(list).flatMap((v) => said(v['name']) ?? []);
  const commands = list(contributes['commands']).slice(0, MOST).flatMap((c): OfferedCommand[] => {
    const id = text(c['command']);
    const [title, category] = [said(typeof c['title'] === 'string' ? c['title'] : object(c['title'])['value']), said(c['category'])];
    return id === null ? [] : [{ id, title: `${category && title ? `${category}: ` : ''}${title ?? id}` }];
  });
  const untrusted = object(object(m['capabilities'])['untrustedWorkspaces'])['supported'];
  return {
    id: `${text(m['publisher']) ?? 'unknown'}.${name}`, name: said(m['displayName']) ?? name, version: text(m['version']), description: said(m['description']),
    author: text(object(m['author'])['name']) ?? text(m['author']) ?? text(m['publisher']), homepage: text(m['homepage']) ?? text(object(m['repository'])['url']) ?? text(m['repository']),
    engine, starts: texts(m['activationEvents']).slice(0, MOST), main: text(m['main']), browser: text(m['browser']), commands: [...new Map(commands.map((c) => [c.id, c])).values()],
    brings: [...NAMED.flatMap(([kind, of]): Brings[] => { const all = list(contributes[kind]); return all.length ? [{ kind, names: [...new Set(all.slice(0, MOST).flatMap((x) => { const n = of(x); const shown = said(n) ?? n; return shown === null ? [] : [shown]; }))] }] : []; }), ...(views.length ? [{ kind: 'views', names: [...new Set(views)] }] : [])],
    settings: list(contributes['configuration']).flatMap((c) => Object.keys(object(c['properties']))).slice(0, MOST),
    needs: texts(m['extensionDependencies']), pack: texts(m['extensionPack']), untrusted: untrusted === true ? 'yes' : untrusted === 'limited' ? 'limited' : untrusted === false ? 'no' : null, uninstall: text(object(m['scripts'])['vscode:uninstall']),
  };
}
