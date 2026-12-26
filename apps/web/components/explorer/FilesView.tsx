import { basename, capital, nodesOf, readableName, type ProjectIndex } from '@rea-studio/anatomy';
import { spaceOf, type Space } from '@rea-studio/anatomy/space';
import type { StudioNode } from '@rea-studio/schema';
import { createContext, useContext, useMemo, useRef } from 'react';
import { isMappable } from '../../lib/programs';
import { megabytes } from '../../lib/sizes';
import { useMore } from '../Say';
import { useKept } from '../useKept';

/** `node`: the part of the map that a file is, if it's one. `of`: how many files a folder has that nobody needs to see one by one. */
interface Entry { path: string; node: StudioNode | null; bytes?: number; of?: number }
interface Dir { name: string; path: string; dirs: Map<string, Dir>; files: (Entry & { name: string })[]; count: number; bytes: number }

function treeOf(entries: Entry[]): Dir {
  const root: Dir = { name: '', path: '', dirs: new Map(), files: [], count: 0, bytes: 0 };
  for (const entry of entries) {
    const { path, of = 1, bytes = 0 } = entry;
    const names = path.split('/').filter(Boolean);
    // Files that are only counted belong in their folder.
    if (entry.of) names.push('');
    let at = root;
    at.count += of;
    at.bytes += bytes;
    for (const name of names.slice(0, -1)) {
      let next = at.dirs.get(name);
      if (!next) {
        next = { name, path: `${at.path}${name}/`, dirs: new Map(), files: [], count: 0, bytes: 0 };
        at.dirs.set(name, next);
      }
      next.count += of;
      next.bytes += bytes;
      at = next;
    }
    at.files.push({ ...entry, name: names.at(-1) ?? basename(path) });
  }
  return root;
}

/** Folders with a single folder inside read as one line: `src/main/lib`. */
function squash(d: Dir): Dir {
  let at = d;
  while (at.files.length === 0 && at.dirs.size === 1) {
    const only = [...at.dirs.values()][0]!;
    at = { ...only, name: `${at.name}/${only.name}` };
  }
  return at;
}

/** What was opened or folded in the lists, by its place in them. It stays that way for as long as the map is open. */
type Turned = ReadonlyMap<string, boolean>;
const Turns = createContext<[Turned, (at: string, on: boolean) => void]>([new Map(), () => undefined]);

/** `picked`: every node of the picked part. A file can be a process and a module as well. */
export function FilesView({ ix, picked, onPart, onFile }: { ix: ProjectIndex; picked: ReadonlySet<string>; onPart: (id: string, keyboard?: boolean) => void; onFile: ((path: string) => void) | null }) {
  const { contents, around, target, unlisted } = ix.project;
  const [turned, setTurned] = useKept<Turned>(ix.project, 'folders', () => new Map());
  const turns = useMemo<[Turned, (at: string, on: boolean) => void]>(() => [turned, (at, on) => setTurned((was) => (was.get(at) === on ? was : new Map(was).set(at, on)))], [turned, setTurned]);
  // Electron's own program is in there too. Its code says nothing about this app, and the app's own code is what's open.
  const engine = target.runsOn?.path ?? null;
  const isMac = around?.some((c) => c.path.startsWith('Contents/')) ?? false;
  const shipped = useMemo(() => {
    // A package.json is a file and the package it's about. The file itself is what's meant here.
    const parts = new Map<string, StudioNode>([...nodesOf(ix, 'package'), ...nodesOf(ix, 'source-map'), ...nodesOf(ix, 'native-addon'), ...nodesOf(ix, 'file')].flatMap((node) => (node.path && (contents || node.kind === 'file') ? [[node.path, node] as const] : [])));
    // The whole list, when the map has it. Otherwise only the files that are parts of the map are known.
    return treeOf(contents ? contents.map((c) => ({ path: c.path, node: parts.get(readableName(c.path)) ?? null, bytes: c.bytes, ...(c.files ? { of: c.files } : {}) })) : [...parts].map(([path, node]) => ({ path, node })));
  }, [ix, contents]);
  const beside = useMemo(() => {
    const addons = new Map(nodesOf(ix, 'native-addon').flatMap((n) => (n.path.startsWith('../') ? [[n.path.slice(3), n] as const] : [])));
    return treeOf((around ?? []).map((c) => ({ path: c.path, node: addons.get(readableName(c.path)) ?? null, bytes: c.bytes, ...(c.files ? { of: c.files } : {}) })));
  }, [ix, around]);
  const space = useMemo(() => spaceOf(ix.project), [ix]);
  const sources = useMemo(() => treeOf(nodesOf(ix, 'source-file').map((node) => ({ path: node.path, node }))), [ix]);
  return (
    <Turns.Provider value={turns}>
    <section className="files" aria-label="Files">
      {space && space.shares.length > 1 && <SpaceView space={space} isWhole={beside.count > 0 || target.appKind === 'android'} />}
      {sources.count > 0 && (
        <div>
          <h2>Original source files <span className="muted num">{sources.count.toLocaleString('en-US')}</span></h2>
          <p className="muted small">Named in the app’s source maps. This is how its authors arranged the code before it was bundled.</p>
          <Folder dir={sources} at="sources:" depth={0} picked={picked} onPart={onPart} />
        </div>
      )}
      {shipped.count > 0 ? (
        <div>
          <h2>Files in the app <span className="muted num">{filesIn(shipped)}</span></h2>
          <p className="muted small">{contents ? 'Everything that was shipped. The ones that are parts of the map can be opened.' : target.appKind === 'android' ? 'An Android app is an archive of many files. This map only knows the ones that its code points to.' : 'The files that this map knows of. An app usually ships more than those.'}</p>
          <Folder dir={shipped} at="app:" depth={0} picked={picked} onPart={onPart} onFile={onFile} />
        </div>
      ) : sources.count === 0 && beside.count === 0 && <p>This kind of app is a single program file, so there are no files to list. Its parts are under Everything.</p>}
      {beside.count > 0 && (
        <div>
          <h2>{isMac ? 'The rest of the app' : shipped.count > 0 ? 'The rest of its folder' : 'Programs in its folder'} <span className="muted num">{unlisted?.isCut && 'the first '}{filesIn(beside)}</span></h2>
          <p className="muted small">{target.appKind === 'electron' ? 'What the app was installed with: Electron itself, and whatever else it brought along.' : isMac ? 'Everything else that’s in it.' : 'What lies next to it. Each can have a map of its own.'}</p>
          <Folder dir={beside} at="beside:" depth={0} picked={picked} onPart={onPart} engine={engine} onFile={onFile && ((path) => onFile(`../${path}`))} />
        </div>
      )}
      {unlisted?.hushed && <p className="files__hushed muted small">{unlisted.hushed === 1 ? 'One file isn’t listed here, because its name sounds' : `${unlisted.hushed.toLocaleString('en-US')} files aren’t listed here, because their names sound`} like something private: a key, a password, a settings file. Programs always are.</p>}
    </section>
    </Turns.Provider>
  );
}

/** What each share is, where its name doesn't say it all. */
const MEANS: Partial<Record<Space['shares'][number]['id'], string>> = {
  engine: 'a whole browser and Node.js. Every Electron app brings its own copy.',
  packages: 'code that others wrote and shared.',
  maps: 'they lead from the packed code back to how it was written.',
};
/** The biggest things in a share: `mostly copilot (222 MB) and git (106 MB)`. */
function most(share: Space['shares'][number]): string | null {
  const all = share.most.filter((m) => m.name !== share.title);
  if (!all.length) return null;
  const said = all.map((m) => `${readableName(m.name)} (${megabytes(m.bytes)})`);
  const words = said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said.at(-1)}` : said[0]!;
  return all.reduce((n, m) => n + m.bytes, 0) > share.bytes / 2 ? `mostly ${words}` : `among them ${words}`;
}

/** What the app takes up, and what for. The bars only repeat the numbers. */
function SpaceView({ space, isWhole }: { space: Space; isWhole: boolean }) {
  const biggest = Math.max(...space.shares.map((s) => s.bytes));
  return (
    <div className="space">
      <h2>Where the space goes <span className="muted num">{megabytes(space.bytes)}</span></h2>
      {!isWhole && <p className="muted small">This is only the app’s own code. Drop its whole folder to see what comes with it, such as Electron itself.</p>}
      <ul className="space__list">
        {space.shares.map((s) => (
          <li key={s.id} className={s.id === 'scripts' || s.id === 'code' ? 'is-own' : undefined}>
            <span className="space__line"><strong>{s.title}</strong> <span className="num">{megabytes(s.bytes)}</span> <span className="muted num small">{s.bytes < space.bytes / 100 ? 'under 1' : Math.round(100 * s.bytes / space.bytes)}%</span></span>
            <span className="space__bar" aria-hidden="true"><span style={{ width: `${Math.max(0.5, 100 * s.bytes / biggest)}%` }} /></span>
            {(MEANS[s.id] ?? most(s)) && <span className="muted small">{capital(MEANS[s.id] ?? most(s)!)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** `1,050 files, 386 MB`, or only how many where nobody knows how big they are. */
const filesIn = ({ count, bytes }: Dir) => (bytes > 0 ? `${count.toLocaleString('en-US')} ${count === 1 ? 'file' : 'files'}, ${megabytes(bytes)}` : count.toLocaleString('en-US'));
const MANY = 40;

/** `at`: which of the lists it's in. `engine`: the file that's Electron itself. */
function Folder({ dir, at, depth, picked, engine = null, onPart, onFile = null }: { dir: Dir; at: string; depth: number; picked: ReadonlySet<string>; engine?: string | null; onPart: (id: string, keyboard?: boolean) => void; onFile?: ((path: string) => void) | null }) {
  const [turned, turn] = useContext(Turns);
  const place = `${at}${dir.path}`;
  const all = turned.get(`all ${place}`) ?? false;
  const list = useRef<HTMLUListElement>(null);
  const more = useMore();
  const dirs = [...dir.dirs.values()].map(squash).sort((a, b) => a.name.localeCompare(b.name));
  const files = [...dir.files].sort((a, b) => a.name.localeCompare(b.name));
  const shown = all ? files : files.slice(0, MANY);
  return (
    <ul className="tree" data-depth={depth} ref={list}>
      {dirs.map((d) => (
        <li key={d.path}>
          <details open={turned.get(`${at}${d.path}`) ?? (depth === 0 && (dir.dirs.size === 1 || dir.count <= MANY))} onToggle={(e) => { e.stopPropagation(); turn(`${at}${d.path}`, e.currentTarget.open); }}>
            <summary><span className="code">{readableName(d.name.replace(/^\//u, ''))}</span> <span className="muted num">{filesIn(d)}</span></summary>
            <Folder dir={d} at={at} depth={depth + 1} picked={picked} engine={engine} onPart={onPart} onFile={onFile} />
          </details>
        </li>
      ))}
      {shown.map((f) => (
        <li key={f.path}>
          {f.node ? <button type="button" className={`tree__file code${picked.has(f.node.id) ? ' is-picked' : ''}`} aria-current={picked.has(f.node.id) || undefined} onClick={(e) => onPart(f.node!.id, e.detail === 0)}>{readableName(f.name)}</button> : f.of ? <span className="tree__plain">{f.of.toLocaleString('en-US')} more files</span> : <span className="tree__plain code">{f.name}</span>}
          {f.bytes !== undefined && <span className="muted small">{f.of ? ', ' : ' '}{megabytes(f.bytes)}</span>}
          {f.path === engine && <span className="muted small">, Electron itself</span>}
          {onFile && !f.of && f.path !== engine && isMappable(f.path) && <> <button type="button" className="act small" onClick={() => onFile(f.path)}>Map it<span className="sr-only"> by itself: {readableName(f.name)}</span></button></>}
        </li>
      ))}
      {files.length > shown.length && <li><button type="button" className="act small" onClick={(e) => { more(e, `${(files.length - shown.length).toLocaleString('en-US')} more shown`, () => list.current?.children[dirs.length + shown.length]?.querySelector('button') ?? list.current?.querySelector('summary, button')); turn(`all ${place}`, true); }}>Show {files.length - shown.length === 1 ? 'one more file' : `${(files.length - shown.length).toLocaleString('en-US')} more files`} here</button></li>}
    </ul>
  );
}
