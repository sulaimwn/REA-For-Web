import { citedNodeIds } from '@rea-studio/ask';
import type { Records } from '../components/useWorkspace';
import { displayName, findingCount, KIND_META, type ProjectIndex } from './project';

export function reportSections(ix: ProjectIndex, title: string, records: Records, note: string | null) {
  const { analysis: a, nodes, edges, target, findings } = ix.project;
  function describe(id: string) {
    const n = ix.byId.get(id);
    if (!n) return 'Unavailable node ' + id;
    const facts = n.evidence.map(e => [e.state, e.confidence + ' confidence', e.location?.file].filter(Boolean).join(' · '));
    return [displayName(n) + ' · ' + KIND_META[n.kind].label + ' · ' + n.origin.source, id, ...facts].join('\n');
  }
  return [
    ['Project', [title, target.version, target.appKind, a.engine.package + ' ' + a.engine.version,
      nodes.length + ' nodes · ' + edges.length + ' links', note].filter(Boolean).join('\n')],
    ['Coverage', [a.coverage.status, a.filesWithAnalysisIssues + ' files with analysis issues',
      (ix.byKind.get('analysis-gap')?.length ?? 0) + ' analysis gaps',
      a.coverage.truncated && 'Collection was truncated.',
      ...a.coverage.limits.map(l => l.name + ': ' + l.value + ' ' + l.unit),
      ...a.limitations, ...a.omitted.map(value => 'Omitted: ' + value)].filter(Boolean).join('\n')],
    ['Findings', findings.map(f => [f.category, f.status, findingCount(ix, f), f.coverage + ' coverage',
      f.unresolvedCount + ' unresolved', ...f.notes].join(' · ')).join('\n')],
    ['Bookmarks and notes', records.bookmarks.map(b => [describe(b.id), b.note].filter(Boolean).join('\n')).join('\n\n')],
    ['Saved Ask conversations', records.answers.map(a => [a.question, a.answer, a.footnote,
      a.truncated && 'Answer was truncated.', !a.toolCalls && 'No project lookups.',
      ...citedNodeIds(a.answer, ix).map(describe)].filter(Boolean).join('\n\n')).join('\n\n---\n\n')],
  ] as const;
}

// Treat all project, note and model text as inert content, including Markdown
// fences and HTML. Only fixed application labels become headings.
export function downloadReport(sections: ReturnType<typeof reportSections>, format: 'html' | 'md') {
  const html = format === 'html';
  const content = html
    ? '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>REA project report</title>' +
      '<style>body{max-width:54rem;margin:auto;padding:2rem;color:#172620;font:16px system-ui}h2{border-top:1px solid #ccd5d1;padding-top:1rem}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:15px/1.6 monospace}</style><h1>REA project report</h1>' +
      sections.map(([name, text]) => '<h2>' + name + '</h2><pre>' +
        (text || 'None').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') + '</pre>').join('') + '</html>'
    : '# REA project report\n\n' + sections.map(([name, text]) =>
        '## ' + name + '\n\n' + (text || 'None').replace(/\r\n?/g, '\n').replace(/^/gm, '    ')).join('\n\n');
  const url = URL.createObjectURL(new Blob([content], { type: html ? 'text/html' : 'text/markdown' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'rea-report.' + format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
