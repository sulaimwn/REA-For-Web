// The name tables are large, and each kind of app needs different ones and is drawn in a way of its own, so both load
// when first needed. In the browser that keeps an Android map from downloading every Windows function name.
import type { Built } from './built.js';
import type { PartIndex } from './parts.js';
import type { ProjectIndex } from './project.js';
import type { AppKind } from './types.js';

interface Tables {
  native: typeof import('./names/native.js');
  dotnet: typeof import('./names/dotnet.js');
  node: typeof import('./names/node.js');
  android: typeof import('./names/android.js');
  androidParts: typeof import('./names/android-parts.js');
  androidEvents: typeof import('./names/android-events.js');
  go: typeof import('./names/go.js');
  windows: typeof import('./names/windows-files.js');
}
const LOAD: { [K in keyof Tables]: () => Promise<Tables[K]> } = {
  native: () => import('./names/native.js'), dotnet: () => import('./names/dotnet.js'), node: () => import('./names/node.js'), android: () => import('./names/android.js'),
  androidParts: () => import('./names/android-parts.js'), androidEvents: () => import('./names/android-events.js'),
  go: () => import('./names/go.js'), windows: () => import('./names/windows-files.js'),
};
const NEEDS: Record<AppKind, readonly (keyof Tables)[]> = {
  electron: ['node'], javascript: ['node'], web: ['node'], dotnet: ['dotnet', 'windows'], native: ['native', 'go', 'windows'], android: ['android', 'androidParts', 'androidEvents'],
};
const loaded: Partial<Tables> = {};

type Draw = (ix: ProjectIndex, parts: PartIndex) => Built;
const DRAW: Record<AppKind, () => Promise<Draw>> = {
  electron: async () => (await import('./electron.js')).buildElectron, javascript: async () => (await import('./electron.js')).buildJavascript, native: async () => (await import('./native.js')).buildNative,
  dotnet: async () => (await import('./dotnet.js')).buildDotnet, android: async () => (await import('./android.js')).buildAndroid, web: async () => (await import('./web.js')).buildWeb,
};
const drawn: Partial<Record<AppKind, Draw>> = {};

/** Loads what this kind of app needs. Await it once before building parts or an anatomy. */
export async function prepareAnatomy(kind: AppKind): Promise<void> {
  const load = async <K extends keyof Tables>(k: K) => { loaded[k] ??= await LOAD[k]() as Tables[K]; };
  await Promise.all([...NEEDS[kind].map(load), (async () => { drawn[kind] ??= await DRAW[kind](); })()]);
}

export function drawingOf(kind: AppKind): Draw {
  const draw = drawn[kind];
  if (!draw) throw new Error(`The drawing of ${kind} apps isn’t loaded. Await prepareAnatomy() first.`);
  return draw;
}

export function table<K extends keyof Tables>(k: K): Tables[K] {
  const t = loaded[k];
  if (!t) throw new Error(`The ${k} names aren’t loaded. Await prepareAnatomy() first.`);
  return t as Tables[K];
}
