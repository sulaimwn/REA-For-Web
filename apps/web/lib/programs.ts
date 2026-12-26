/** Programs and libraries that an app may bring along, by their names. Each can have a map of its own. */
export const isProgram = (path: string): boolean => /\.(?:node|exe|dll|dylib|so(?:\.[\d.]+)?)$/iu.test(path);
