// Where an app's space goes: Electron, its own code, the packages and programs it brings along.
import type { StudioProject } from '@rea-studio/schema';

type Shipped = NonNullable<StudioProject['contents']>[number];
export interface Share {
  id: 'engine' | 'scripts' | 'packages' | 'programs' | 'archives' | 'media' | 'maps' | 'code' | 'resources' | 'assets' | 'rest';
  title: string;
  bytes: number;
  files: number;
  /** The biggest things in it, by the folder or file they're in. */
  most: { name: string; bytes: number }[];
}
export interface Space { bytes: number; files: number; /** The biggest first, and whatever is left over last. */ shares: Share[] }

/** `719 MB`, `9.6 MB`, `14 KB`. */
export const sizeText = (bytes: number): string => { const mb = bytes / 1_048_576; return mb >= 100 ? `${Math.round(mb)} MB` : mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`; };

const TITLES: Record<Share['id'], string> = {
  engine: 'Electron itself', scripts: 'Its own scripts and pages', packages: 'Packages from others', programs: 'Programs and libraries', archives: 'Archives', media: 'Pictures, sounds and fonts',
  maps: 'Source maps', code: 'Its code', resources: 'Pictures, layouts and texts', assets: 'Files of its own', rest: 'Everything else',
};

/** What every Electron app has next to its program, by the names Electron ships them under. */
const ENGINE = /^(?:locales\/[\w-]+\.pak|swiftshader\/.*|[\w-]+\.pak|icudtl\.dat|(?:snapshot_blob|v8_context_snapshot)[\w.]*\.bin|LICENSES?\.(?:chromium\.html|electron\.txt)|version|(?:lib)?(?:ffmpeg|EGL|GLESv2|vk_swiftshader|vulkan(?:-1)?)\.(?:dll|dylib|so[\d.]*)|vk_swiftshader_icd\.json|d3dcompiler_\d+\.dll|dxcompiler\.dll|dxil\.dll|chrome-sandbox|chrome_crashpad_handler)$|(?:^|\/)Electron Framework\.framework\/|(?:^|\/)[^/]+ Helper(?: \([\w ]+\))?\.app\//iu;
/** The program that is Electron, with the app's name on it. Nothing else at the top is nearly as big. */
const LEAST_ENGINE = 60e6;

const KINDS: readonly (readonly [Share['id'], RegExp])[] = [
  ['maps', /\.map$/iu],
  ['scripts', /\.(?:[cm]?js|jsc|css|html?)$/iu],
  ['programs', /\.(?:exe|dll|node|so(?:\.[\d.]+)?|dylib|wasm|sys|lib|obj|pdb|com)$|(?:^|\/)(?:bin|libexec)\/(?:[^./]*$|(?:.*\/)?$)/iu],
  ['archives', /\.(?:asar|zip|7z|tar|tgz|gz|xz|br|zst|nupkg|jar|whl|vsix)$/iu],
  ['media', /\.(?:png|jpe?g|gif|svg|webp|avif|bmp|ico|icns|car|mp[34]|m4[av]|wav|ogg|opus|flac|aac|webm|mov|ttf|otf|ttc|woff2?|eot)$|(?:^|\/)(?:images?|img|icons?|fonts?|emojis?|sounds?|media)\/$/iu],
];
const ANDROID: readonly (readonly [Share['id'], RegExp])[] = [
  ['code', /(?:^|\/)classes\d*\.dex$/iu], ['programs', /(?:^|\/)lib\/[^/]+\//u], ['resources', /(?:^|\/)(?:res|r)\/|(?:^|\/)resources\.(?:arsc|pb)$/u], ['assets', /(?:^|\/)assets\//u],
];

/** Folders that say nothing about what's in them. */
const PLAIN = /^(?:\.\.|modules?|resources|app|libs?|bin|dist|build|out|src|static|public|assets|vendor|usr|opt|contents|frameworks|macos|helpers|node_modules|prebuilds|(?:arm|x86|mips|riscv)[\w-]*|res|base)$/iu;
/** What to call the place of a file: its package, the first folder with a telling name, or itself. */
function placeOf(path: string, id: Share['id']): string {
  if (id === 'resources') return /resources\.\w+$/u.test(path) ? 'texts and tables' : 'pictures and layouts';
  if (id === 'packages') return /.*(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/u.exec(path)?.[1] ?? path;
  const parts = path.split('/').filter(Boolean);
  const folders = path.endsWith('/') ? parts : parts.slice(0, -1);
  return (folders.find((f) => !PLAIN.test(f)) ?? parts.at(-1) ?? path).replace(/-\d+$/u, '');
}

type Listed = Pick<StudioProject, 'target' | 'contents' | 'around'>;
/** Which of the files next to an app's code are Electron's own. */
function electronsIn({ target, around }: Listed): (path: string) => boolean {
  // Where every release has a folder of its own, Electron's files are in there, and only its program lies above.
  const release = (around ?? []).map((f) => /^([^/]+\/)icudtl\.dat$/u.exec(f.path)?.[1]).find((x) => x !== undefined) ?? '';
  const inside = (path: string) => (release && path.startsWith(release) ? path.slice(release.length) : path);
  const engine = target.runsOn?.path ?? (around ?? []).filter((f) => !f.path.includes('/') && f.bytes > LEAST_ENGINE && !/\.(?!exe$)[a-z]\w*$/iu.test(f.path)).sort((a, b) => b.bytes - a.bytes)[0]?.path;
  return (path) => path === engine || ENGINE.test(inside(path));
}

export interface Growth { from: number; to: number; /** What the difference is mostly made of. */ most: { name: string; bytes: number; isNew: boolean } | null }
/** What became of the size of a whole folder, or of an Android app. Null when one of the two isn't known as a whole. */
export function growthOf(before: Listed, after: Listed): Growth | null {
  const placesOf = (p: Listed) => {
    if (!p.contents || (p.target.appKind !== 'android' && !p.around?.length)) return null;
    const isEngine = electronsIn(p);
    const places = new Map<string, number>();
    const add = (path: string, bytes: number, isBeside: boolean) => { const name = isBeside && isEngine(path) ? 'Electron itself' : placeOf(path, /(?:^|\/)node_modules\//u.test(path) ? 'packages' : 'rest'); places.set(name, (places.get(name) ?? 0) + bytes); };
    for (const f of p.contents) add(f.path, f.bytes, false);
    for (const f of p.around ?? []) add(f.path, f.bytes, true);
    return places;
  };
  const [old, now] = [placesOf(before), placesOf(after)];
  if (!old || !now) return null;
  const sum = (places: ReadonlyMap<string, number>) => [...places.values()].reduce((n, b) => n + b, 0);
  const [from, to] = [sum(old), sum(now)];
  const by = [...new Set([...old.keys(), ...now.keys()])].map((name) => ({ name, bytes: ((now.get(name) ?? 0) - (old.get(name) ?? 0)) * Math.sign(to - from || 1), isNew: !old.has(name) })).sort((a, b) => b.bytes - a.bytes)[0];
  return { from, to, most: by && by.bytes > Math.abs(to - from) / 2 ? by : null };
}

/** Null when the map doesn't have a list of all files, or it says nothing of what the app takes up. */
export function spaceOf(project: Listed): Space | null {
  const { target, contents, around } = project;
  const isAndroid = target.appKind === 'android';
  if (!contents || (!isAndroid && target.appKind !== 'electron')) return null;
  const isEngine = electronsIn(project);
  const shares = new Map<Share['id'], { bytes: number; files: number; places: Map<string, number> }>();
  const add = (f: Shipped, id: Share['id']) => {
    const s = shares.get(id) ?? { bytes: 0, files: 0, places: new Map<string, number>() };
    const place = placeOf(f.path, id);
    s.bytes += f.bytes; s.files += f.files ?? 1;
    s.places.set(place, (s.places.get(place) ?? 0) + f.bytes);
    shares.set(id, s);
  };
  const kindOf = (path: string) => (isAndroid ? ANDROID : KINDS).find(([, is]) => is.test(path))?.[0] ?? 'rest';
  for (const f of contents) add(f, !isAndroid && /(?:^|\/)node_modules\//u.test(f.path) ? 'packages' : kindOf(f.path));
  // Next to the app's own code, a script is as likely somebody else's.
  for (const f of around ?? []) add(f, isEngine(f.path) ? 'engine' : /(?:^|\/)node_modules\//u.test(f.path) ? 'packages' : kindOf(f.path));
  const bytes = [...shares.values()].reduce((n, s) => n + s.bytes, 0);
  if (!bytes) return null;
  const rest = shares.get('rest') ?? { bytes: 0, files: 0, places: new Map<string, number>() };
  for (const [id, s] of shares) if (id !== 'rest' && s.bytes < bytes / 100) {
    shares.delete(id);
    rest.bytes += s.bytes; rest.files += s.files;
    for (const [place, n] of s.places) rest.places.set(place, (rest.places.get(place) ?? 0) + n);
    shares.set('rest', rest);
  }
  const share = ([id, s]: [Share['id'], typeof rest]): Share => ({
    id, title: isAndroid && id === 'programs' ? 'Machine code' : TITLES[id], bytes: s.bytes, files: s.files,
    most: id === 'engine' ? [] : [...s.places].map(([name, n]) => ({ name, bytes: n })).sort((a, b) => b.bytes - a.bytes).filter((m) => m.bytes >= s.bytes / 12).slice(0, 3),
  });
  return { bytes, files: [...shares.values()].reduce((n, s) => n + s.files, 0), shares: [...shares].map(share).sort((a, b) => Number(a.id === 'rest') - Number(b.id === 'rest') || b.bytes - a.bytes) };
}
