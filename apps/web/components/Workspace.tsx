import { useState } from 'react';
import { citedNodeIds } from '@rea-studio/ask';
import { displayName, findingCount, isUnlikelyEndpoint, type ProjectIndex } from '../lib/project';
import { downloadReport, reportSections } from '../lib/report';
import { AnswerMarkdown } from './AnswerMarkdown';
import { CATEGORY_KIND, CATEGORY_LABEL } from './Sidebar';
import type { Workspace } from './useWorkspace';

interface Props {
  ix: ProjectIndex;
  title: string;
  workspace: Workspace;
  onSelect: (id: string) => void;
}

export function Overview({ ix, title, workspace, onSelect, note }: Props & { note: string | null }) {
  const { project, byKind } = ix;
  const { analysis, findings } = project;
  const { coverage } = analysis;
  const gaps = byKind.get('analysis-gap') ?? [];
  const unresolved = findings.reduce((n, f) => n + f.unresolvedCount, 0);
  const metrics = [
    ['Nodes', project.nodes.length], ['Links', project.edges.length],
    ['Unresolved', unresolved], ['Analysis gaps', gaps.length],
  ] as const;
  const peak = Math.max(1, ...findings.map(f => findingCount(ix, f)));
  const remembered = workspace.recent.some(r => r.key === workspace.key);
  return <section className="workspace" aria-label="Project overview">
    <h3>{title}</h3>
    <div className="muted">{analysis.engine.package} {analysis.engine.version} · {coverage.status} coverage</div>
    <dl className="metrics">
      {metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value.toLocaleString()}</dd></div>)}
    </dl>
    <button className="btn" onClick={() => workspace.remember(!remembered)}>
      {remembered ? 'Forget project name' : 'Remember project'}
    </button>
    <p className="muted">Project names stay in {workspace.privateJob ? 'this tab' : 'this browser'} under Saved. No project file is copied.</p>
    <details className="report"><summary>Export report</summary>
    <p className="muted">Includes findings, coverage, saved notes and Ask conversations. Review before sharing.</p>
    <div className="work-actions">
      {(['md', 'html'] as const).map(format => <button className="btn" key={format}
        onClick={() => downloadReport(reportSections(ix, title, workspace.records, note), format)}>
        {format === 'md' ? 'Markdown' : 'HTML'}
      </button>)}
    </div>
    </details>
    <h4>Analysis coverage</h4>
    <p>{analysis.filesWithAnalysisIssues} files with analysis issues. {coverage.truncated && 'Collection was truncated.'}</p>
    {coverage.status !== 'complete' && <p>Missing findings may still exist in the app.</p>}
    {gaps.length > 0 && <button className="link" onClick={() => onSelect(gaps[0]!.id)}>Inspect first analysis gap</button>}
    <details><summary>Limits and omissions</summary>
      {coverage.limits.map((limit, i) => <p key={i}>{limit.name} · {limit.value} {limit.unit}</p>)}
      {analysis.limitations.map((line, i) => <p key={i}>{line}</p>)}
      {analysis.omitted.length > 0 && <p>Omitted · {analysis.omitted.join(', ')}</p>}
      {!coverage.limits.length && !analysis.limitations.length && !analysis.omitted.length && <p>None reported.</p>}
    </details>
    <h4>Findings by category</h4>
    <p className="muted">Select a category to inspect its first mapped node.</p>
    {findings.map(f => {
      const nodes = byKind.get(CATEGORY_KIND[f.category]) ?? [];
      const first = nodes.find(n => !isUnlikelyEndpoint(n)) ?? nodes[0];
      const count = findingCount(ix, f);
      const label = CATEGORY_LABEL[f.category];
      return <div className="coverage-row" key={f.category}>
        <div className="work-line">
          {first ? <button className="link" onClick={() => onSelect(first.id)}>{label}</button> : label}
          <span className="num">{count.toLocaleString()}</span>
        </div>
        <div className="meter"><span style={{ width: (100 * count / peak) + '%' }} /></div>
        <small>{f.coverage} coverage{f.status !== 'found' && ' · ' + f.status.replaceAll('-', ' ')}
          {f.unresolvedCount > 0 && ' · ' + f.unresolvedCount + ' unresolved'}</small>
        {f.notes.length > 0 && <details><summary>Details</summary>{f.notes.map((line, i) => <p key={i}>{line}</p>)}</details>}
      </div>;
    })}
  </section>;
}

export function Bookmark({ workspace, id }: { workspace: Workspace; id: string }) {
  const saved = workspace.records.bookmarks.find(b => b.id === id);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  return <div className="bookmark">
    {editing ? <>
      <label>Note (optional)<textarea className="search" rows={3} maxLength={5000} value={draft}
        onChange={e => setDraft(e.target.value)} /></label>
      <div className="work-actions">
        <button className="btn btn--primary" onClick={() => {
          if (workspace.change(r => ({ ...r, bookmarks: [{ id, note: draft }, ...r.bookmarks.filter(b => b.id !== id)] }))) setEditing(false);
        }}>Save bookmark</button>
        <button className="link" onClick={() => setEditing(false)}>Cancel</button>
      </div>
    </> : <>
      <button className="link" onClick={() => { setEditing(true); setDraft(saved?.note ?? ''); }}>
        {saved ? '★ Bookmarked · Edit note' : '☆ Bookmark and add a note'}
      </button>
      {saved?.note && <p className="work-note">{saved.note}</p>}
    </>}
  </div>;
}

export function Saved({ ix, workspace, onSelect, onShowNodes }: Omit<Props, 'title'> & { onShowNodes: (ids: string[]) => void }) {
  const { records, change, recent, key } = workspace;
  return <section className="workspace" aria-label="Saved work">
    <h3>Saved work</h3>
    <p className="muted">{workspace.privateJob ? 'Stored for this browser tab only.' : 'Stored in this browser on this device.'}</p>
    <h4>Bookmarks · {records.bookmarks.length}</h4>
    {!records.bookmarks.length && <p>Choose a node and bookmark it in Inspector.</p>}
    {records.bookmarks.map(b => {
      const node = ix.byId.get(b.id);
      return <div className="saved-entry" key={b.id}>
        <div className="work-line">
          {node ? <button className="link" onClick={() => onSelect(b.id)}>{displayName(node)}</button> : 'Unavailable node'}
          <button className="link" onClick={() => change(r => ({ ...r, bookmarks: r.bookmarks.filter(item => item.id !== b.id) }))}>Remove</button>
        </div>
        {b.note && <p className="work-note">{b.note}</p>}
      </div>;
    })}
    <h4>Ask conversations · {records.answers.length}</h4>
    {!records.answers.length && <p>Save a question and its answer from Ask.</p>}
    {records.answers.map((item, i) => {
      const ids = citedNodeIds(item.answer, ix);
      return <details key={item.question + i} className="saved-entry">
        <summary>{item.question}</summary>
        <AnswerMarkdown text={item.answer} onNode={onSelect} known={id => ix.byId.has(id)} />
        <p className="muted">{item.footnote}{item.truncated && ' · Incomplete answer'}{!item.toolCalls && ' · No project lookups'}</p>
        <div className="work-actions">
          {ids.length > 0 && <button className="btn" onClick={() => onShowNodes(ids)}>Show cited nodes</button>}
          <button className="link" onClick={() => change(r => ({ ...r, answers: r.answers.filter(a =>
            a.question !== item.question || a.answer !== item.answer) }))}>Delete conversation</button>
        </div>
      </details>;
    })}
    <h4>Recent projects</h4>
    {!recent.length && <p>Use Remember project in Overview to add a project.</p>}
    {recent.map(r => <div className="saved-entry" key={r.key}>
      {r.key === key ? <strong>{r.title} · Current</strong> : <a href={r.path}>{r.title}</a>}
      <div className="muted">{new Date(r.time).toLocaleDateString()}{r.path === '/open' && ' · Reopen the local file'}</div>
    </div>)}
    {recent.length > 0 && <button className="link" onClick={workspace.clearRecent}>Clear recent projects</button>}
  </section>;
}
