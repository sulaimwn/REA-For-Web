// What the packages of Go's own library are for, and which of their functions reach outside the program.
import type { NamePurpose, Purpose } from '../purposes.js';

const OS: Record<string, Purpose> = {
  Getenv: 'system', LookupEnv: 'system', Environ: 'system', Setenv: 'system', Unsetenv: 'system', ExpandEnv: 'system', Hostname: 'system', Getwd: 'system', UserHomeDir: 'system', UserConfigDir: 'system', UserCacheDir: 'system', Executable: 'system', Getpid: 'system', Getuid: 'security', Geteuid: 'security',
  StartProcess: 'processes', FindProcess: 'processes', Exit: 'startup', readlink: 'files', open: 'files',
};
/** Those that go through a file that's open already: printing to the screen is one. */
const OPEN_FILE = /^(?:File|file)\./u;
const NET = /^(?:Dial\w*|Listen\w*|Lookup\w*|Dialer\.\w+|Resolver\.Lookup\w+|Interfaces|InterfaceAddrs|TCPListener\.\w+|UDPConn\.\w+|TCPConn\.\w+)$/u;
const HTTP = /^(?:Get|Post|PostForm|Head|ListenAndServe\w*|Serve\w*|NewRequest\w*|Handle|HandleFunc|(?:Client|Server|Transport)\.\w+|ServeMux\.\w+)$/u;
const BY_PACKAGE: [RegExp, Purpose, telling?: RegExp][] = [
  [/^os\/exec$/u, 'processes'], [/^os\/user$/u, 'security'], [/^os\/signal$/u, 'startup'],
  [/^(?:io\/ioutil|io\/fs|embed|archive\/.+|compress\/.+)$/u, 'files', /^(?:Read(?:File|All|Dir)|WriteFile|TempFile|TempDir|WalkDir|OpenReader|NewReader|NewWriter|Create\w*|(?:Reader|Writer|File)\.\w+)$/u], [/^path\/filepath$/u, 'files', /^(?:Walk|WalkDir|Glob|EvalSymlinks)$/u],
  [/^net$/u, 'network', NET], [/^net\/http$/u, 'network', HTTP], [/^(?:net\/(?:smtp|rpc|textproto|http\/.+)|crypto\/tls)$/u, 'network', /^(?:Dial\w*|SendMail|Client\.\w+|Listen|NewListener)$/u],
  [/^database\/sql/u, 'data'], [/^(?:crypto(?:\/.+)?|hash(?:\/.+)?)$/u, 'crypto', /^(?!Hash\.|New$|init)/u],
  [/^(?:fmt|bufio|flag|text\/tabwriter)$/u, 'console'], [/^log(?:\/.+)?$/u, 'logging'], [/^time$/u, 'time'], [/^(?:sync(?:\/.+)?|context|internal\/(?:poll|sync))$/u, 'threads'], [/^errors$/u, 'errors'], [/^plugin$/u, 'loading'], [/^syscall$/u, 'components'],
  [/^(?:strings|strconv|bytes|unicode(?:\/.+)?|regexp(?:\/.+)?|text\/.+|html(?:\/.+)?|encoding(?:\/.+)?|mime(?:\/.+)?|path|net\/(?:url|mail|netip))$/u, 'text'], [/^(?:math(?:\/.+)?)$/u, 'math'],
];

/** `name` without its package: `ReadFile` or `Client.Do`. */
export function classifyGo(pack: string, name: string): NamePurpose {
  if (/^(?:runtime(?:\/.+)?|internal\/.+|reflect|unsafe|type:.*|go:.*|unique|weak|iter)$/u.test(pack)) return { purpose: 'basics', weak: true, runtime: /^(?:runtime$|type:|go:|internal\/)/u.test(pack) };
  // A small letter first: a helper that the compiler reached into the library for.
  if (pack === 'os') return { purpose: /^Process\./u.test(name) ? 'processes' : Object.hasOwn(OS, name) ? OS[name]! : 'files', weak: OPEN_FILE.test(name) || name === 'Exit' || (/^[a-z]/u.test(name) && !Object.hasOwn(OS, name)), runtime: false };
  const found = BY_PACKAGE.find(([p]) => p.test(pack));
  return found ? { purpose: found[1], weak: found[2] !== undefined && !found[2].test(name), runtime: false } : { purpose: 'basics', weak: true, runtime: false };
}
/** Go's own packages have plain names. Everybody else's start with an address. */
export const isGoLibrary = (pack: string): boolean => pack !== 'main' && !pack.split('/')[0]!.includes('.');
