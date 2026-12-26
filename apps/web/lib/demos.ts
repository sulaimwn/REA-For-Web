// The example apps, from the manifest the build writes. Independent of the folder the server starts in.
import demoIndex from '../public/projects/index.json';
import type { Thumb } from './preview';

export interface DemoEntry {
  slug: string;
  title: string;
  /** One or two sentences for the examples list. */
  blurb: string;
  name: string;
  version: string | null;
  /** `StudioProject.target.appKind`; lets the MCP endpoint list demos without loading them. */
  appKind: string;
  nodes: number;
  edges: number;
  coverage: string;
  /** What's left out of this copy of the app, if anything. */
  sample: string | null;
  /** The first sentences of its summary, as plain text, for search engines and link previews. */
  summary: string;
  thumb: Thumb;
}

export function loadDemos(): DemoEntry[] {
  // Callers may sort their list without changing the shared imported manifest.
  return [...demoIndex] as DemoEntry[];
}
