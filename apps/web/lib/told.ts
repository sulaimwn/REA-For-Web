// What this site says about an app, worked out once: coming back to a big app's map shouldn't take a second.
import { buildAnatomy, buildParts, codeIn, indexProject, type Anatomy, type PartIndex, type ProjectIndex } from '@rea-studio/anatomy';
import type { StudioProject } from '@rea-studio/schema';

interface Told { ix: ProjectIndex; parts: PartIndex; anatomy: Anatomy; code: ReturnType<typeof codeIn> }
const all = new WeakMap<StudioProject, Told>();

export function tell(project: StudioProject): Told {
  const known = all.get(project);
  if (known) return known;
  const ix = indexProject(project);
  const parts = buildParts(ix);
  const told = { ix, parts, anatomy: buildAnatomy(project, ix, parts), code: codeIn(project) };
  all.set(project, told);
  return told;
}
