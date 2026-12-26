// The name tables are large, and each kind of app needs different ones, so they load when first needed. In the
// browser that keeps an Android map from downloading every Windows function name.
import type { AppKind } from './types.js';

interface Tables {
  native: typeof import('./names/native.js');
  dotnet: typeof import('./names/dotnet.js');
  node: typeof import('./names/node.js');
  android: typeof import('./names/android.js');
  androidParts: typeof import('./names/android-parts.js');
}
const LOAD: { [K in keyof Tables]: () => Promise<Tables[K]> } = {
  native: () => import('./names/native.js'), dotnet: () => import('./names/dotnet.js'), node: () => import('./names/node.js'), android: () => import('./names/android.js'),
  androidParts: () => import('./names/android-parts.js'),
};
const NEEDS: Record<AppKind, readonly (keyof Tables)[]> = {
  electron: ['node'], javascript: ['node'], web: ['node'], dotnet: ['dotnet'], native: ['native'], android: ['android', 'androidParts'],
};
const loaded: Partial<Tables> = {};

/** Loads what this kind of app needs. Await it once before building parts or an anatomy. */
export async function prepareAnatomy(kind: AppKind): Promise<void> {
  const load = async <K extends keyof Tables>(k: K) => { loaded[k] ??= await LOAD[k]() as Tables[K]; };
  await Promise.all(NEEDS[kind].map(load));
}

export function table<K extends keyof Tables>(k: K): Tables[K] {
  const t = loaded[k];
  if (!t) throw new Error(`The ${k} names aren’t loaded. Await prepareAnatomy() first.`);
  return t as Tables[K];
}
