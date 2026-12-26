/** Programs and libraries that an app may bring along, by their names. Each can have a map of its own. */
export const isProgram = (path: string): boolean => /\.(?:node|exe|dll|dylib|so(?:\.[\d.]+)?)$/iu.test(path);
/** The same, and whole apps inside an app: some keep their pages in a second archive. */
export const isMappable = (path: string): boolean => isProgram(path) || /\.(?:asar|apk|aab)$/iu.test(path);
