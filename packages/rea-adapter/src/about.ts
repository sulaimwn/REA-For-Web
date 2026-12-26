// What an app says about itself in its package.json: the name people know, a line on what it's for, who made it.
import type { AboutTarget, StudioProject } from '@rea-studio/schema';
import type { AppFiles } from './excerpts.js';

const line = (v: unknown): string | undefined => { const s = typeof v === 'string' ? v.replace(/\s+/gu, ' ').trim() : ''; return s && s.length <= 300 ? s : undefined; };

export async function withAbout(project: StudioProject, files: AppFiles): Promise<StudioProject> {
  if (project.target.appKind !== 'electron' && project.target.appKind !== 'javascript') return project;
  let p: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(await files.read('package.json') ?? '');
    if (parsed === null || typeof parsed !== 'object') return project;
    p = parsed as typeof p;
  } catch { return project; }
  const author = p['author'];
  // An address in the author's line is for the authors' mail, not for a map of their app.
  const by = line(author !== null && typeof author === 'object' ? (author as { name?: unknown }).name : author)?.replace(/\s*[<(].*$/u, '');
  const about: AboutTarget = {};
  for (const [key, value] of [['productName', line(p['productName'])], ['description', line(p['description'])], ['author', by], ['license', line(p['license'])]] as const) if (value) about[key] = value;
  return Object.keys(about).length ? { ...project, target: { ...project.target, about } } : project;
}
