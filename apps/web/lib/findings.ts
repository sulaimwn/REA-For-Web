// What REA looked for, in plain words, with what the counts are counts of.
import { findingCount, nodesOf, type ProjectIndex } from '@rea-studio/anatomy';
import type { FindingCategory, FindingCoverage } from '@rea-studio/schema';

export const CATEGORY: Record<FindingCategory, string> = {
  processes: 'Processes', windows: 'Windows', ipc: 'Messages', 'bridge-apis': 'Bridges', 'native-addons': 'Native add-ons', storage: 'Stored data', workers: 'Workers', endpoints: 'Web addresses',
  imports: 'Imports', 'source-files': 'Original source files', types: 'Classes', methods: 'Methods', 'native-imports': 'System functions', 'external-apis': 'Library methods', functions: 'Functions',
  components: 'App components', permissions: 'Permissions',
};

/** What the count is a count of. A bare 0 would read as "it has none", which static analysis never shows. */
export function foundWords(ix: ProjectIndex, f: FindingCoverage): string {
  const n = (v: number) => v.toLocaleString('en-US');
  if (f.category === 'imports') {
    // The app's own files import each other too; those links don't use a module.
    const used = ix.project.edges.filter((e) => e.relation === 'imports' && ix.byId.get(e.target)?.kind === 'external-module').length;
    return `${n(nodesOf(ix, 'external-module').length)} modules, used in ${n(used)} places`;
  }
  if (f.category === 'endpoints') {
    const likely = findingCount(ix, f);
    const unlikely = nodesOf(ix, 'endpoint').length - likely;
    return [likely ? n(likely) : 'none likely', unlikely > 0 && `${n(unlikely)} unlikely`].filter(Boolean).join(', ');
  }
  return n(findingCount(ix, f));
}

/** The kinds REA looked for and didn't find, or null when it found some of each. */
export function notFound(ix: ProjectIndex): string | null {
  const blanks = ix.project.findings.filter((f) => f.status !== 'found').map((f) => CATEGORY[f.category].toLowerCase());
  return blanks.length ? `Looked for, but not found: ${blanks.join(', ')}. There may still be some.` : null;
}

/** The analyzer and its release. REA's own files don't record which release wrote them. */
export const engineWords = ({ engine }: ProjectIndex['project']['analysis']): string => engine.package === 'rea-for-web' ? 'this site’s own reader' : `${engine.package}${/^\d/u.test(engine.version) ? ` ${engine.version}` : ', release not recorded'}`;
