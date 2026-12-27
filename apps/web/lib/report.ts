// A report of one app to keep or send: the summary, what was found, what couldn't be read, notes and answers.
import { displayName, isGuess, nodesOf, plainText, typeName, whereOf, type Anatomy, type ProjectIndex } from '@rea-studio/anatomy';
import { citedNodeIds } from '@rea-studio/ask/tools';
import type { Records } from '../components/useWorkspace';
import { categoryWords, engineWords, foundWords, notFound } from './findings.ts';
import { groupNotes, plainNote } from './notes.ts';
import { saveFile } from './save-file.ts';

export function reportSections(ix: ProjectIndex, anatomy: Anatomy, title: string, records: Records, note: string | null) {
  const { analysis: a, target, findings } = ix.project;
  const describe = (id: string) => {
    const n = ix.byId.get(id);
    if (!n) return `A part this version of the app doesn’t have (${id})`;
    const at = whereOf(n.evidence);
    return [`${displayName(n)}, ${typeName(n).toLowerCase()}${isGuess(n) ? ' (this site’s guess)' : n.origin.source === 'rea' || ix.reader !== 'REA' ? '' : ' (read by this site)'}`, at && `at ${at}`].filter(Boolean).join('\n');
  };
  const plainAnswer = (text: string) => text.replace(/\[([^\]\n]*)\]\(node:[^)\n]*\)/gu, '$1');
  return [
    ['In short', [`${title}${target.version ? ` ${target.version}` : ''}`, ...anatomy.summary.map(plainText), note].filter(Boolean).join('\n\n')],
    ['Worth a look', anatomy.checks.map((c) => `${c.title}\n${plainText(c.text)}`).join('\n\n')],
    ['Paths through it', anatomy.paths.slice(0, 40).map((p) => [p.title, ...p.steps.map((s, i) => `  ${i + 1}. ${plainText(s.text)}${s.where ? ` (${s.where})` : ''}`)].join('\n')).join('\n\n')],
    ['What was found', [...findings.filter((f) => f.status === 'found').map((f) => [`${categoryWords(ix, f.category)}: ${foundWords(ix, f)}`, f.unresolvedCount && `${f.unresolvedCount} not readable.`, ...f.notes.map(plainNote)].filter(Boolean).join(' ').replace(/(?<=: [\d,]+) (?=\S)/u, '. ')), notFound(ix)].filter(Boolean).join('\n')],
    [`What ${ix.reader} couldn’t see`, [
      `Coverage: ${a.coverage.status}.`, a.filesWithAnalysisIssues > 0 && `${a.filesWithAnalysisIssues} files lost their links.`, `${nodesOf(ix, 'analysis-gap').length} parts couldn’t be read.`,
      a.coverage.truncated && 'Collection stopped early at a limit.', ...groupNotes(a.limitations).map((g) => `${g.text}${g.count > 1 ? ` (${g.count - 1} more like this, about other files)` : ''}`),
    ].filter(Boolean).join('\n')],
    ['Notes', records.bookmarks.map((b) => [describe(b.id), b.note].filter(Boolean).join('\n')).join('\n\n')],
    ['Kept answers', records.answers.map((x) => [x.question, plainAnswer(x.answer), x.footnote, x.truncated && 'This answer was cut short.',
      ...citedNodeIds(x.answer, ix).map(describe)].filter(Boolean).join('\n\n')).join('\n\n---\n\n')],
    ['About this report', [`Analyzed with ${engineWords(a)}, which ${target.appKind === 'web' ? 'opened the page once in Chrome and read its scripts' : 'reads an app’s files without running them'}.`, `File fingerprint (SHA-256): ${target.sha256}`, 'Something missing here isn’t proof that the app doesn’t have it.'].join('\n')],
  ] as const;
}

const slug = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '') || 'app';

// Treat all project, note and model text as inert content, including Markdown
// fences and HTML. Only fixed application labels become headings.
export function reportText(sections: ReturnType<typeof reportSections>, format: 'html' | 'md'): string {
  const filled = sections.filter(([, text]) => text);
  if (format === 'md') return `# App report\n\n${filled.map(([name, text]) => `## ${name}\n\n${text.replace(/\r\n?/gu, '\n').replace(/^/gmu, '    ')}`).join('\n\n')}\n`;
  const safe = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>App report</title><style>body{max-width:52rem;margin:auto;padding:2.5rem 1.5rem;color:#0f1f19;font:17px/1.55 system-ui,sans-serif}h1{font-size:2.2rem}h2{margin-top:2.4rem;padding-top:1rem;border-top:2px solid #17594a}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}</style><h1>App report</h1>${filled.map(([name, text]) => `<h2>${name}</h2><pre>${safe(text)}</pre>`).join('')}</html>`;
}

export function downloadReport(sections: ReturnType<typeof reportSections>, format: 'html' | 'md', title: string) {
  saveFile(new Blob([reportText(sections, format)], { type: format === 'html' ? 'text/html' : 'text/markdown' }), `${slug(title)}-report.${format}`);
}
