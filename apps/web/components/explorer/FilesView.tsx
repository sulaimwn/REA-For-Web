import { basename, nodesOf, type ProjectIndex } from '@rea-studio/anatomy';
import type { StudioNode } from '@rea-studio/schema';
import { useMemo, useState } from 'react';

interface Dir { name: string; path: string; dirs: Map<string, Dir>; files: { name: string; node: StudioNode }[]; count: number }

function treeOf(entries: { path: string; node: StudioNode }[]): Dir {
  const root: Dir = { name: '', path: '', dirs: new Map(), files: [], count: 0 };
  for (const { path, node } of entries) {
    const names = path.split('/').filter(Boolean);
    let at = root;
    at.count++;
    for (const name of names.slice(0, -1)) {
      let next = at.dirs.get(name);
      if (!next) {
        next = { name, path: `${at.path}${name}/`, dirs: new Map(), files: [], count: 0 };
        at.dirs.set(name, next);
      }
      next.count++;
      at = next;
    }
    at.files.push({ name: names.at(-1) ?? basename(path), node });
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
export function FilesView({ ix, picked, onPart }: { ix: ProjectIndex; picked: ReadonlySet<string>; onPart: (id: string) => void }) {
  const shipped = useMemo(() => treeOf(nodesOf(ix, 'file').filter((f) => f.path !== '').map((node) => ({ path: node.path, node }))), [ix]);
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
          <h2>Files in the app <span className="muted num">{shipped.count.toLocaleString('en-US')}</span></h2>
          <p className="muted small">What was actually shipped.</p>
          <Folder dir={shipped} depth={0} picked={picked} onPart={onPart} />
        </div>
      ) : sources.count === 0 && <p>This kind of app is a single program file, so there are no files to list. Its parts are under Everything.</p>}
    </section>
  );
}

const MANY = 40;

function Folder({ dir, depth, picked, onPart }: { dir: Dir; depth: number; picked: ReadonlySet<string>; onPart: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const dirs = [...dir.dirs.values()].map(squash).sort((a, b) => a.name.localeCompare(b.name));
  const files = [...dir.files].sort((a, b) => a.name.localeCompare(b.name));
  const shown = all ? files : files.slice(0, MANY);
  return (
    <ul className="tree" data-depth={depth}>
      {dirs.map((d) => (
        <li key={d.path}>
          <details open={depth === 0 && (dir.dirs.size === 1 || dir.count <= MANY)}>
            <summary><span className="code">{d.name.replace(/^\//u, '')}</span> <span className="muted num">{d.count.toLocaleString('en-US')}</span></summary>
            <Folder dir={d} depth={depth + 1} picked={picked} onPart={onPart} />
          </details>
        </li>
      ))}
      {shown.map((f) => (
        <li key={f.node.id}><button type="button" className={`tree__file code${picked.has(f.node.id) ? ' is-picked' : ''}`} aria-current={picked.has(f.node.id) || undefined} onClick={() => onPart(f.node.id)}>{f.name}</button></li>
      ))}
      {files.length > shown.length && <li><button type="button" className="act small" onClick={() => setAll(true)}>Show {files.length - shown.length === 1 ? 'one more file' : `${(files.length - shown.length).toLocaleString('en-US')} more files`} here</button></li>}
    </ul>
  );
}
