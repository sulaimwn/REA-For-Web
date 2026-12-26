/** Programs and libraries that an app may bring along, by their names. Each can have a map of its own. */
export const isProgram = (path: string): boolean => /\.(?:node|exe|dll|dylib|so(?:\.[\d.]+)?)$/iu.test(path);
/** The same, and whole apps inside an app: some keep their pages in a second archive. */
export const isMappable = (path: string): boolean => isProgram(path) || /\.(?:asar|apk|aab)$/iu.test(path);

/** In the folder that an Electron app is installed in, the program that holds Electron itself: the biggest there is, right inside it. */
export function engineIn<T extends { path: string; bytes: number }>(files: readonly T[]): T | null {
  return files.filter(({ path, bytes }) => bytes > 40_000_000 && (/^[^/]+$/u.test(path) || /\.framework\//u.test(path)) && !/\.(?:dll|pak|bin|dat|so)$/iu.test(path))
    .reduce<T | null>((most, f) => (most && most.bytes >= f.bytes ? most : f), null);
}
