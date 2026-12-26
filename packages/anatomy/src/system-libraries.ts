// Libraries that come with Windows, Linux and macOS, as opposed to files a program brings along.
import { basename } from './project.js';
import { table } from './tables.js';

const UNIX = new Set('libc libdl libm libpthread librt libresolv libutil libcrypt libnsl libgcc_s libstdc++ libc++ libc++abi libobjc libsystem'.split(' '));
/** Families with a number or a longer name behind them. The ones Visual C++ brings along are nearly on every PC. */
const FAMILY = /^(?:api-ms-win-|ext-ms-|vcruntime\d|msvcp\d|msvcr\d|concrt\d|vcomp\d|vccorlib\d|mfc\w*\d|d3d\w*$|d2d1|icu(?:uc|in)?$|mf\w*$|xinput|xaudio|x3daudio|windows\.|ld-linux|ld-musl|linux-vdso|libsystem[._]|kernel\.appcore|system\.native)/u;

/** In a native add-on these names stand for the program that loads it, whatever that is called. */
export const isLoader = (library: string): boolean => /^(?:node|electron|nw|iojs)\.(?:exe|dll)$/iu.test(basename(library));

/** Whether a library is part of the operating system. Null when its name isn't a file's, so there's no telling. */
export function isSystemLibrary(library: string): boolean | null {
  const file = basename(library).toLowerCase();
  if (/^\/?(?:system\/library|usr\/lib)\//iu.test(library) || /\.framework\//u.test(library)) return !/@rpath|@executable_path|@loader_path/u.test(library);
  const name = file.replace(/(?:\.\w+)?\.dylib$|\.so[\d.]*$|\.(?:dll|drv|cpl|ocx|exe|sys)$/u, '');
  // Windows has a libcrypto.dll of its own, which says nothing about libcrypto.so.3.
  if (UNIX.has(name) || FAMILY.test(name) || (!/\.so[\d.]*$|\.dylib$/u.test(file) && table('windows').WINDOWS_FILES.has(name))) return true;
  return name === file ? null : false;
}
