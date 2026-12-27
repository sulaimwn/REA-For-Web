// What a browser extension says about itself in its manifest.json, the same for its older and newer ways of writing it:
// where it runs, which pages it has, and what it asks the browser for.

export interface ContentScript {
  scripts: string[];
  styles: string[];
  /** The addresses of pages that it's put into, as patterns: `*://*.example.com/*`. */
  matches: string[];
  except: string[];
  /** Before anything of the page is there, once the page can be read, or some time after. */
  when: 'start' | 'end' | 'idle';
  /** Also in the frames inside a page. */
  isInFrames: boolean;
  /** Among the page's own scripts, which can see it there and get in its way. */
  isInPage: boolean;
}
export type PageRole = 'popup' | 'options' | 'side-panel' | 'devtools' | 'new-tab' | 'history' | 'bookmarks' | 'sandbox';
export interface Asked { name: string; /** It asks for that later, if at all. */ isOptional: boolean }
export interface Manifest {
  /** 2 or 3: Chrome no longer runs the older ones. */
  generation: number;
  name: string | null;
  version: string | null;
  description: string | null;
  author: string | null;
  homepage: string | null;
  /** It names itself for Firefox. */
  isForFirefox: boolean;
  /** `page`: a page that nobody sees, made for the older ones. `stays`: that page is there all the time. */
  background: { scripts: string[]; page: string | null; stays: boolean } | null;
  content: ContentScript[];
  pages: { role: PageRole; path: string }[];
  permissions: Asked[];
  /** Websites it may read and change, as patterns. */
  hosts: Asked[];
  /** Websites and other extensions that may send it messages. */
  callers: string[];
  /** Files of its own that websites may load. */
  shared: string[];
  /** What it blocks or changes on its way, as lists that the browser goes through itself. */
  rules: string[];
  /** What its own pages may load and run. */
  policy: string | null;
  /** Where the browser looks for a newer version. */
  updates: string | null;
}

type Loose = Record<string, unknown>;
const object = (v: unknown): Loose => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Loose) : {});
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []).filter((x): x is string => typeof x === 'string' && x !== '');
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.map(object) : []);

/** Without its comments. Nothing between quotes is one, and one that never ends takes the rest with it. */
function withoutComments(json: string): string {
  const kept: string[] = [];
  let from = 0;
  const upTo = (what: string, at: number) => { const end = json.indexOf(what, at); return end < 0 ? json.length : end; };
  for (let at = 0; at < json.length; at++) {
    if (json[at] === '"') { for (at++; at < json.length && json[at] !== '"' && json[at] !== '\n'; at++) if (json[at] === '\\') at++; continue; }
    const isLine = json.startsWith('//', at);
    if (!isLine && !json.startsWith('/*', at)) continue;
    kept.push(json.slice(from, at));
    from = isLine ? upTo('\n', at) : upTo('*/', at + 2) + 2;
    at = from - 1;
  }
  return kept.join('') + json.slice(from);
}
/** Browsers allow comments in it. */
function parse(json: string): Loose {
  const plain = json.replace(/^\ufeff/u, '');
  try { return object(JSON.parse(plain)); } catch { /* with its comments taken out, maybe */ }
  try { return object(JSON.parse(withoutComments(plain))); } catch { return {}; }
}

/** `*://*.example.com/*`, `<all_urls>` and `file:///*` say where, `tabs` says what. The older ones have both in one list. */
const isPattern = (name: string): boolean => name === '<all_urls>' || /^(?:\*|https?|wss?|ftp|file|chrome|chrome-extension|moz-extension|data|blob):\/\//iu.test(name);

/** A path in the extension, from the top. */
const inside = (path: string): string => path.split(/[?#]/u)[0]!.split('/').reduce<string[]>((way, step) => { if (step === '..') way.pop(); else if (step !== '' && step !== '.') way.push(step); return way; }, []).join('/');
const paths = (v: unknown): string[] => texts(v).map(inside);

/** Null when it's the manifest of something else: apps for phones and websites have files by that name too. `read`: gives the text of a file in the extension. */
export async function readManifest(json: string, read: (path: string) => Promise<string | null>): Promise<Manifest | null> {
  const m = parse(json);
  const generation = Number(m['manifest_version']);
  if (![1, 2, 3].includes(generation) || text(m['name']) === null) return null;

  // Names can be written once for each language, and here's only which one is meant.
  const wanted = JSON.stringify([m['name'], m['short_name'], m['description'], m['author']]).includes('__MSG_') ? text(m['default_locale']) ?? 'en' : null;
  const words = new Map(wanted === null ? [] : Object.entries(parse(await read(`_locales/${inside(wanted)}/messages.json`) ?? '')).map(([key, v]) => [key.toLowerCase(), text(object(v)['message'])]));
  const said = (v: unknown): string | null => { const given = text(v)?.replace(/__MSG_([\w@]+)__/gu, (_, key: string) => words.get(key.toLowerCase()) ?? ''); return given?.trim() || null; };

  const background = object(m['background']);
  const [scripts, page] = [[...paths(background['service_worker']), ...paths(background['scripts'])], paths(background['page'])[0] ?? null];
  const button = [m['action'], m['browser_action'], m['page_action']].map(object).find((x) => Object.keys(x).length) ?? {};
  const own = object(m['chrome_url_overrides']);
  const pages: [PageRole, unknown][] = [
    ['popup', button['default_popup']], ['options', object(m['options_ui'])['page'] ?? m['options_page']], ['side-panel', object(m['side_panel'])['default_path'] ?? object(m['sidebar_action'])['default_panel']],
    ['devtools', m['devtools_page']], ['new-tab', own['newtab']], ['history', own['history']], ['bookmarks', own['bookmarks']], ...texts(object(m['sandbox'])['pages']).map((p): [PageRole, unknown] => ['sandbox', p]),
  ];
  const asked = (key: string, isOptional: boolean): Asked[] => texts(m[key]).map((name) => ({ name, isOptional }));
  const all = [...asked('permissions', false), ...asked('host_permissions', false), ...asked('optional_permissions', true), ...asked('optional_host_permissions', true)];
  // What it needs from the start was put in before what it may ask for later.
  const once = (list: Asked[]): Asked[] => { const names = new Set<string>(); return list.filter((x) => !names.has(x.name) && names.add(x.name)); };
  const callers = object(m['externally_connectable']);
  const policy = m['content_security_policy'];
  return {
    generation, name: said(m['name']), version: text(m['version']), description: said(m['description']), author: said(m['author']) ?? said(object(m['developer'])['name']) ?? said(object(m['author'])['name']), homepage: text(m['homepage_url']) ?? text(object(m['developer'])['url']),
    isForFirefox: Object.keys(object(object(m['browser_specific_settings'] ?? m['applications'])['gecko'])).length > 0,
    background: scripts.length || page !== null ? { scripts, page, stays: generation < 3 && background['persistent'] !== false } : null,
    content: list(m['content_scripts']).map((c) => ({
      scripts: paths(c['js']), styles: paths(c['css']), matches: texts(c['matches']), except: [...texts(c['exclude_matches']), ...texts(c['exclude_globs'])],
      when: c['run_at'] === 'document_start' ? 'start' : c['run_at'] === 'document_end' ? 'end' : 'idle', isInFrames: c['all_frames'] === true, isInPage: c['world'] === 'MAIN',
    })),
    pages: pages.flatMap(([role, path]) => paths(path).map((p) => ({ role, path: p }))),
    permissions: once(all.filter((x) => !isPattern(x.name))), hosts: once(all.filter((x) => isPattern(x.name))),
    callers: [...texts(callers['matches']), ...texts(callers['ids'])],
    shared: (Array.isArray(m['web_accessible_resources']) ? m['web_accessible_resources'] : []).flatMap((x) => (typeof x === 'string' ? [x] : texts(object(x)['resources']))),
    rules: list(object(m['declarative_net_request'])['rule_resources']).flatMap((r) => paths(r['path'])),
    policy: text(policy) ?? text(object(policy)['extension_pages']), updates: text(m['update_url']),
  };
}
