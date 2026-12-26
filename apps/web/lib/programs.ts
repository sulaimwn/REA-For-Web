/** Programs and libraries that an app may bring along, by their names. Each can have a map of its own. */
export const isProgram = (path: string): boolean => /\.(?:node|exe|dll|dylib|so(?:\.[\d.]+)?)$/iu.test(path);
/** Programs of a Mac app, which have no ending: those in its MacOS folder, and the one that a framework is named after. */
const isMacProgram = (path: string): boolean => /(?:^|\/)Contents\/MacOS\/[^/]+$|(?:^|\/)([^/]+)\.framework\/(?:Versions\/[^/]+\/)?\1$/u.test(path);
/** The same, and whole apps inside an app: some keep their pages in a second archive. */
export const isMappable = (path: string): boolean => isProgram(path) || isMacProgram(path) || /\.(?:asar|apk|aab)$/iu.test(path);
