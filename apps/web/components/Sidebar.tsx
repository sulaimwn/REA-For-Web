'use client';

import type { FindingCategory, StudioNode, StudioNodeKind } from '@rea-studio/schema';
import { useMemo, useRef, useState } from 'react';
import { displayName, findingCount, isUnlikelyEndpoint, KIND_META, KIND_ORDER, type ProjectIndex } from '../lib/project';
import { indexSearch, searchNodes } from '../lib/node-search';
import { KindGlyph } from './KindGlyph';

export const CATEGORY_KIND: Record<FindingCategory, StudioNodeKind> = {
  processes: 'process',
  windows: 'window',
  ipc: 'ipc-channel',
  'bridge-apis': 'bridge-api',
  'native-addons': 'native-addon',
  storage: 'storage',
  workers: 'worker',
  endpoints: 'endpoint',
  imports: 'external-module',
  'source-files': 'source-file',
  types: 'managed-type',
  methods: 'managed-method',
  'native-imports': 'native-import',
  'external-apis': 'external-member',
  functions: 'native-function',
  components: 'android-component',
  permissions: 'android-permission',
};

export const CATEGORY_LABEL: Record<FindingCategory, string> = {
  processes: 'Processes',
  windows: 'Windows',
  ipc: 'IPC channels',
  'bridge-apis': 'Bridge APIs',
  'native-addons': 'Native add-ons',
  storage: 'Storage keys',
  workers: 'Workers',
  endpoints: 'Likely endpoints',
  imports: 'Imports',
  'source-files': 'Recovered source files',
  types: 'Types',
  methods: 'Methods',
  'native-imports': 'Native library calls',
  'external-apis': 'External APIs called',
  functions: 'Functions',
  components: 'App components',
  permissions: 'Permissions',
};

type Tab = 'findings' | 'source' | 'files';

interface TreeDir {
  name: string;
  path: string;
  dirs: Map<string, TreeDir>;
  leaves: { name: string; node: StudioNode }[];
  count: number;
}

function buildTree(entries: { path: string; node: StudioNode }[]): TreeDir {
  const root: TreeDir = { name: '', path: '', dirs: new Map(), leaves: [], count: 0 };
  for (const { path, node } of entries) {
    const parts = path.split('/').filter(Boolean);
    let dir = root;
    dir.count++;
    for (const part of parts.slice(0, -1)) {
      let next = dir.dirs.get(part);
      if (!next) {
        next = { name: part, path: `${dir.path}${part}/`, dirs: new Map(), leaves: [], count: 0 };
        dir.dirs.set(part, next);
      }
      next.count++;
      dir = next;
    }
    dir.leaves.push({ name: parts[parts.length - 1] ?? path, node });
  }
  return root;
}

function TreeView({ dir, depth, open, toggle, selectedId, onSelect }: { dir: TreeDir; depth: number; open: Set<string>; toggle: (p: string) => void; selectedId: string | null; onSelect: (id: string) => void }) {
  const dirs = [...dir.dirs.values()].sort((a, b) => a.name.localeCompare(b.name));
  const leaves = [...dir.leaves].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <ul className="tree" role={depth === 0 ? 'tree' : 'group'}>
      {dirs.map((d) => {
        const isOpen = open.has(d.path);
        return (
          <li key={d.path} role="treeitem" aria-expanded={isOpen}>
            <button type="button" className="tree__dir" style={{ paddingLeft: depth * 12 + 6 }} onClick={() => toggle(d.path)}>
              <span className="tree__caret">{isOpen ? '▾' : '▸'}</span>
              {d.name}
              <span className="muted num"> {d.count}</span>
            </button>
            {isOpen && <TreeView dir={d} depth={depth + 1} open={open} toggle={toggle} selectedId={selectedId} onSelect={onSelect} />}
          </li>
        );
      })}
      {leaves.map((l) => (
        <li key={l.node.id} role="treeitem">
          <button
            type="button"
            className={`tree__leaf ${l.node.id === selectedId ? 'is-selected' : ''}`}
            style={{ paddingLeft: depth * 12 + 20 }}
            onClick={() => onSelect(l.node.id)}
            title={displayName(l.node)}
          >
            {l.name}
          </button>
        </li>
      ))}
    </ul>
  );
}

interface Props {
  ix: ProjectIndex;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function Sidebar({ ix, selectedId, onSelect }: Props) {
  const [tab, setTab] = useState<Tab>('findings');
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<StudioNodeKind | null>(null);
  const [open, setOpen] = useState<Set<string>>(() => new Set(['app/', 'app/src/']));
  const toggle = (p: string) => setOpen((s) => {
    const next = new Set(s);
    if (next.has(p)) next.delete(p);
    else next.add(p);
    return next;
  });

  const sourceTree = useMemo(() => buildTree((ix.byKind.get('source-file') ?? []).map((n) => ({ path: n.kind === 'source-file' ? n.path : n.label, node: n }))), [ix]);
  const fileTree = useMemo(
    () => buildTree((ix.byKind.get('file') ?? []).filter((n) => n.kind === 'file' && n.path !== '').map((n) => ({ path: n.kind === 'file' ? n.path : '', node: n }))),
    [ix],
  );

  const q = query.trim();
  const searching = q !== '';
  const [searchKind, setSearchKind] = useState<StudioNodeKind | ''>('');
  const index = useMemo(() => searching ? indexSearch(ix.project.nodes) : [], [ix, searching]);
  const results = useMemo(() => searchNodes(index, q), [index, q]);
  const byKind = useMemo(() => {
    const groups = new Map<StudioNodeKind, StudioNode[]>();
    for (const node of results) {
      const group = groups.get(node.kind);
      if (group) group.push(node);
      else groups.set(node.kind, [node]);
    }
    return groups;
  }, [results]);
  const matches = searchKind ? byKind.get(searchKind) ?? [] : results;

  // Endpoint candidates Studio judged unlikely (T012) stay one click away, never removed.
  const [showUnlikely, setShowUnlikely] = useState(false);
  const all = kindFilter ? ix.byKind.get(kindFilter) ?? [] : [];
  const unlikely = all.filter(isUnlikelyEndpoint);
  const listed = showUnlikely ? all : all.filter((n) => !isUnlikelyEndpoint(n));

  return (
    <nav className="sidebar" aria-label="Explorer">
      <input
        className="search" type="search" placeholder="Search names, files, IDs…" value={query} aria-label="Search nodes"
        onChange={(e) => {
          setQuery(e.target.value);
          if (!e.target.value.trim()) setSearchKind('');
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && matches[0]) onSelect(matches[0].id);
        }}
      />

      {searching ? (
        <section aria-label="Search results">
          <select
            className="search search-kind" aria-label="Filter search by kind" value={searchKind}
            onChange={(e) => setSearchKind(e.target.value as StudioNodeKind | '')}
          >
            <option value="">All kinds ({results.length.toLocaleString()})</option>
            {KIND_ORDER.filter((kind) => byKind.has(kind) || kind === searchKind).map((kind) => (
              <option key={kind} value={kind}>{KIND_META[kind].plural} ({(byKind.get(kind)?.length ?? 0).toLocaleString()})</option>
            ))}
          </select>
          {matches.length ? (
            <NodeList key={`${searchKind}:${q}`} nodes={matches} selectedId={selectedId} onSelect={onSelect} />
          ) : (
            <p className="empty" role="status">
              {results.length ? (
                <>No matches in this kind. <button type="button" className="link" onClick={() => setSearchKind('')}>Show all {results.length} matches</button></>
              ) : 'No matches. Try fewer words or part of a file name.'}
            </p>
          )}
        </section>
      ) : (
        <>
          <div className="tabs" role="tablist">
            {(['findings', 'source', 'files'] as const).filter((t) => t === 'findings' || (t === 'source' ? sourceTree.count : fileTree.count) > 0 || !['dotnet', 'native', 'android'].includes(ix.project.target.appKind)).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'tab--on' : ''}`} onClick={() => setTab(t)}>
                {t === 'findings' ? 'Findings' : t === 'source' ? `Source (${sourceTree.count})` : `Files (${fileTree.count})`}
              </button>
            ))}
          </div>

          {tab === 'findings' && (
            <section>
              <ul className="findings">
                {ix.project.findings.map((f) => {
                  const kind = CATEGORY_KIND[f.category];
                  const on = kindFilter === kind;
                  return (
                    <li key={f.category}>
                      <button
                        type="button"
                        className={`finding ${f.status === 'found' ? '' : 'finding--none'} ${on ? 'finding--on' : ''}`}
                        onClick={() => setKindFilter(on ? null : kind)}
                        title={f.notes.join('\n')}
                      >
                        <KindGlyph kind={kind} />
                        <span className="finding__label">{CATEGORY_LABEL[f.category]}</span>
                        <span className="flag">{f.unresolvedCount > 0 ? `${f.unresolvedCount} unresolved` : ''}</span>
                        <span className="finding__count">{f.status === 'found' ? findingCount(ix, f) : 'not found'}</span>
                      </button>
                      {on && f.notes.length > 0 && (
                        <ul className="finding__notes">
                          {f.notes.map((n) => (
                            <li key={n}>{n}</li>
                          ))}
                        </ul>
                      )}
                      {on && <NodeList nodes={listed} selectedId={selectedId} onSelect={onSelect} key={String(showUnlikely)} />}
                      {on && unlikely.length > 0 && (
                        <button type="button" className="link finding__more" onClick={() => setShowUnlikely(!showUnlikely)}>
                          {showUnlikely ? `Hide the ${unlikely.length} unlikely candidates` : `Show ${unlikely.length} unlikely REA candidates`}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {(ix.byKind.get('analysis-gap')?.length ?? 0) > 0 && (
                <button type="button" className={`finding finding--gap ${kindFilter === 'analysis-gap' ? 'finding--on' : ''}`} onClick={() => setKindFilter(kindFilter === 'analysis-gap' ? null : 'analysis-gap')}>
                  <KindGlyph kind="analysis-gap" />
                  <span className="finding__label">Analysis gaps</span>
                  <span />
                  <span className="finding__count">{ix.byKind.get('analysis-gap')?.length}</span>
                </button>
              )}
              {kindFilter === 'analysis-gap' && <NodeList nodes={listed} selectedId={selectedId} onSelect={onSelect} key={String(showUnlikely)} />}
            </section>
          )}

          {tab === 'source' &&
            (sourceTree.count === 0 ? (
              <p className="empty">No source maps with recoverable sources were found.</p>
            ) : (
              <TreeView dir={sourceTree} depth={0} open={open} toggle={toggle} selectedId={selectedId} onSelect={onSelect} />
            ))}
          {tab === 'files' && <TreeView dir={fileTree} depth={0} open={open} toggle={toggle} selectedId={selectedId} onSelect={onSelect} />}
        </>
      )}
    </nav>
  );
}

const PAGE_SIZE = 50;

function NodeList({ nodes, selectedId, onSelect }: { nodes: StudioNode[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const [start, setStart] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const end = Math.min(start + PAGE_SIZE, nodes.length);
  function goTo(offset: number) {
    setStart(offset);
    const sidebar = list.current?.closest('.sidebar');
    if (sidebar && list.current) {
      const delta = list.current.getBoundingClientRect().top - sidebar.getBoundingClientRect().top;
      if (delta < 0) sidebar.scrollTop += delta;
    }
  }
  if (nodes.length === 0) return <p className="empty">Nothing here.</p>;
  return (
    <ul className="node-list" ref={list}>
      {nodes.length > PAGE_SIZE && (
        <li className="node-list__pages">
          <button type="button" className="link" disabled={!start} onClick={() => goTo(start - PAGE_SIZE)}>Prev</button>
          <span className="muted num" role="status">{start + 1}–{end} of {nodes.length.toLocaleString()}</span>
          <button type="button" className="link" disabled={end === nodes.length} onClick={() => goTo(end)}>Next</button>
        </li>
      )}
      {nodes.slice(start, end).map((n) => (
        <li key={n.id}>
          <button type="button" className={`node-list__item ${n.id === selectedId ? 'is-selected' : ''}`} onClick={() => onSelect(n.id)} title={displayName(n)}>
            <KindGlyph kind={n.kind} />
            <span className="node-list__name">{displayName(n)}</span>
            <span className={isUnlikelyEndpoint(n) ? 'flag node-list__kind' : 'muted node-list__kind'}>{isUnlikelyEndpoint(n) ? 'unlikely' : KIND_META[n.kind].label}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
