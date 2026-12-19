import { searchableText } from '@rea-studio/ask/tools';
import type { StudioNode } from '@rea-studio/schema';
import { displayName, KIND_META } from './project.ts';

/** Cache normalized text while searching, without rebuilding it for each keystroke. */
export function indexSearch(nodes: StudioNode[]) {
  return nodes.map((node) => {
    const name = displayName(node).toLowerCase();
    const locations = new Set(node.evidence.map((e) => e.location?.file).filter(Boolean));
    const text = [name, KIND_META[node.kind].label, searchableText(node), ...locations].join(' ').toLowerCase();
    return { node, name, text };
  });
}

/** Stable within each group, including on very large maps. Keep every match accessible. */
export function searchNodes(index: ReturnType<typeof indexSearch>, query: string): StudioNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  const exact: StudioNode[] = [];
  const names: StudioNode[] = [];
  const details: StudioNode[] = [];
  for (const { node, name, text } of index) {
    if (node.id.toLowerCase() === q || name === q) exact.push(node);
    else if (!words.every((word) => text.includes(word))) continue;
    else if (name.includes(q)) names.push(node);
    else details.push(node);
  }
  return exact.concat(names, details);
}
