import { basename, nodesOf, type ProjectIndex } from '@rea-studio/anatomy';
import type { StudioNode } from '@rea-studio/schema';
import { useMemo, useState } from 'react';
import { isProgram } from '../../lib/programs';
import { megabytes } from '../../lib/sizes';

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

/** `picked`: every node of the picked part. A file can be a process and a module as well. */
export function FilesView({ ix, picked, onPart, onFile }: { ix: ProjectIndex; picked: ReadonlySet<string>; onPart: (id: string) => void; onFile: ((path: string) => void) | null }) {
  const { contents, around, target } = ix.project;
  const shipped = useMemo(() => {
    // A package.json is a file and the package it's about. The file itself is what's meant here.
    const parts = new Map<string, StudioNode>([...nodesOf(ix, 'package'), ...nodesOf(ix, 'source-map'), ...nodesOf(ix, 'native-addon'), ...nodesOf(ix, 'file')].flatMap((node) => (node.path && (contents || node.kind === 'file') ? [[node.path, node] as const] : [])));
    // The whole list, when the map has it. Otherwise only the files that are parts of the map are known.
    return treeOf(contents ? contents.map((c) => ({ path: c.path, node: parts.get(c.path) ?? null, bytes: c.bytes, ...(c.files ? { of: c.files } : {}) })) : [...parts].map(([path, node]) => ({ path, node })));
  }, [ix, contents]);
  const beside = useMemo(() => {
    const addons = new Map(nodesOf(ix, 'native-addon').flatMap((n) => (n.path.startsWith('../') ? [[n.path.slice(3), n] as const] : [])));
    return treeOf((around ?? []).map((c) => ({ path: c.path, node: addons.get(c.path) ?? null, bytes: c.bytes, ...(c.files ? { of: c.files } : {}) })));
  }, [ix, around]);
  const sources = useMemo(() => treeOf(nodesOf(ix, 'source-file').map((node) => ({ path: node.path, node }))), [ix]);
  return (
    <section className="files" aria-label="Files">
      {sources.count > 0 && (
        <div>
          <h2>Original source files <span className="muted num">{sources.count.toLocaleString('en-US')}</span></h2>
          <p className="muted small">Named in the app’s source maps. This is how its authors arranged the code before it was bundled.</p>
          <Folder dir={sources} depth={0} picked={picked} onPart={onPart} />
        </div>
      )}
      {shipped.count > 0 ? (
        <div>
          <h2>Files in the app <span className="muted num">{filesIn(shipped)}</span></h2>
          <p className="muted small">{contents ? 'Everything that was shipped. The ones that are parts of the map can be opened.' : target.appKind === 'android' ? 'An Android app is an archive of many files. This map only knows the ones that its code points to.' : 'What was actually shipped.'}</p>
          <Folder dir={shipped} depth={0} picked={picked} onPart={onPart} onFile={onFile} />
        </div>
      ) : sources.count === 0 && beside.count === 0 && <p>This kind of app is a single program file, so there are no files to list. Its parts are under Everything.</p>}
      {beside.count > 0 && (
        <div>
          <h2>{shipped.count > 0 ? 'The rest of its folder' : 'Programs in its folder'} <span className="muted num">{filesIn(beside)}</span></h2>
          <p className="muted small">{target.appKind === 'electron' ? 'What the app was installed with: Electron itself, and whatever else it brought along.' : 'What lies next to it. Each can have a map of its own.'}</p>
          <Folder dir={beside} depth={0} picked={picked} onPart={onPart} onFile={onFile && ((path) => onFile(`../${path}`))} />
        </div>
      )}
    </section>
  );
}

/** `1,050 files, 386 MB`, or only how many where nobody knows how big they are. */
const filesIn = ({ count, bytes }: Dir) => (bytes > 0 ? `${count.toLocaleString('en-US')} ${count === 1 ? 'file' : 'files'}, ${megabytes(bytes)}` : count.toLocaleString('en-US'));
const MANY = 40;

function Folder({ dir, depth, picked, onPart, onFile = null }: { dir: Dir; depth: number; picked: ReadonlySet<string>; onPart: (id: string) => void; onFile?: ((path: string) => void) | null }) {
  const [all, setAll] = useState(false);
  const dirs = [...dir.dirs.values()].map(squash).sort((a, b) => a.name.localeCompare(b.name));
  const files = [...dir.files].sort((a, b) => a.name.localeCompare(b.name));
  const shown = all ? files : files.slice(0, MANY);
  return (
    <ul className="tree" data-depth={depth}>
      {dirs.map((d) => (
        <li key={d.path}>
          <details open={depth === 0 && (dir.dirs.size === 1 || dir.count <= MANY)}>
            <summary><span className="code">{d.name.replace(/^\//u, '')}</span> <span className="muted num">{filesIn(d)}</span></summary>
            <Folder dir={d} depth={depth + 1} picked={picked} onPart={onPart} onFile={onFile} />
          </details>
        </li>
      ))}
      {shown.map((f) => (
        <li key={f.path}>
          {f.node ? <button type="button" className={`tree__file code${picked.has(f.node.id) ? ' is-picked' : ''}`} aria-current={picked.has(f.node.id) || undefined} onClick={() => onPart(f.node!.id)}>{f.name}</button> : f.of ? <span className="tree__plain">{f.of.toLocaleString('en-US')} more files</span> : <span className="tree__plain code">{f.name}</span>}
          {f.bytes !== undefined && <span className="muted small">{f.of ? ', ' : ' '}{megabytes(f.bytes)}</span>}
          {onFile && !f.of && isProgram(f.path) && <> <button type="button" className="act small" onClick={() => onFile(f.path)}>Map it<span className="sr-only"> by itself: {f.name}</span></button></>}
        </li>
      ))}
      {files.length > shown.length && <li><button type="button" className="act small" onClick={() => setAll(true)}>Show {files.length - shown.length === 1 ? 'one more file' : `${(files.length - shown.length).toLocaleString('en-US')} more files`} here</button></li>}
    </ul>
  );
}
