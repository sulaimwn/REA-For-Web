// What a command of an install script comes down to. Whoever reads the map decides by it whether to let the script run, so
// every part of the command ends up somewhere: in a file that can be read, in a program with a name, or in what couldn't be
// read. Nothing is dropped without a word.

export interface Parts {
  /** Files of the package that Node.js runs. */
  files: string[];
  /** JavaScript that's written right there: `node -e "…"`. */
  code: string[];
  /** Programs by name, and what npm and its like are told to do, where that gets more code: `npm install`, `npx`. */
  programs: string[];
  /** What nobody can read here: shell scripts, code in another language, a file that's put there later. */
  unread: string[];
}
export interface Surroundings {
  /** The file of the package that this leads to from a folder, the way Node.js looks for it. */
  find: (folder: string, path: string) => { path: string; isScript: boolean } | null;
  /** The scripts of its package.json. */
  scripts: Readonly<Record<string, string>>;
}

/** Longer than any that somebody wrote by hand. */
const LONGEST = 20_000;
const MOST_COMMANDS = 400;

/** The commands in a line, each as its words, with those in `$(…)` and backticks after them. Quotes and what stands between two commands are what shells make of them. */
export function commandsIn(line: string): string[][] {
  const commands: string[][] = [];
  const inner: string[] = [];
  let words: string[] = [];
  let word: string | null = null;
  const endWord = () => { if (word !== null) words.push(word); word = null; };
  const endCommand = () => { endWord(); if (words.length) commands.push(words); words = []; };
  const nested = (from: number): number => {
    // `from` is behind `$(`. What's inside can have brackets of its own.
    let depth = 1;
    let i = from;
    for (; i < line.length && depth > 0; i++) if (line[i] === '(') depth++; else if (line[i] === ')') depth--;
    inner.push(line.slice(from, depth ? i : i - 1));
    return i;
  };
  for (let i = 0; i < line.length;) {
    const c = line[i]!;
    if (c === '\\' && i + 1 < line.length) { word = (word ?? '') + (/[\s"'\\$`&|;()<>]/u.test(line[i + 1]!) ? line[i + 1]! : `\\${line[i + 1]!}`); i += 2; continue; }
    if (c === "'") { const end = line.indexOf("'", i + 1); word = (word ?? '') + line.slice(i + 1, end < 0 ? undefined : end); i = end < 0 ? line.length : end + 1; continue; }
    if (c === '"') {
      word ??= '';
      for (i++; i < line.length && line[i] !== '"';) {
        if (line[i] === '\\' && /["\\$`]/u.test(line[i + 1] ?? '')) { word += line[i + 1]!; i += 2; } else if (line[i] === '$' && line[i + 1] === '(') { i = nested(i + 2); word += '…'; } else if (line[i] === '`') { const end = line.indexOf('`', i + 1); inner.push(line.slice(i + 1, end < 0 ? undefined : end)); i = end < 0 ? line.length : end + 1; word += '…'; } else word += line[i++]!;
      }
      i++;
      continue;
    }
    if (c === '`') { const end = line.indexOf('`', i + 1); inner.push(line.slice(i + 1, end < 0 ? undefined : end)); i = end < 0 ? line.length : end + 1; word = `${word ?? ''}…`; continue; }
    if ((c === '$' || c === '<' || c === '>') && line[i + 1] === '(') { i = nested(i + 2); word = `${word ?? ''}…`; continue; }
    if (c === '>' || c === '<') { if (word !== null && /^\d$/u.test(word)) word = null; endWord(); i++; while (line[i] === '>' || line[i] === '<') i++; if (line[i] === '&') { i++; while (/[\d-]/u.test(line[i] ?? '')) i++; } else { while (line[i] === ' ') i++; while (i < line.length && !/[\s;&|]/u.test(line[i]!)) i++; } continue; }
    if (c === '&' && line[i + 1] === '>') { endWord(); i += 2; while (line[i] === '>' || line[i] === ' ') i++; while (i < line.length && !/[\s;&|]/u.test(line[i]!)) i++; continue; }
    if (/[;&|\n(){}]/u.test(c) && !(c === '{' && word !== null) && !(c === '}' && word !== null)) { endCommand(); i++; continue; }
    if (/\s/u.test(c)) { endWord(); i++; continue; }
    word = (word ?? '') + c;
    i++;
  }
  endCommand();
  return [...commands, ...inner.flatMap((x) => (x === line ? [] : commandsIn(x)))].slice(0, MOST_COMMANDS);
}

/** Words in front of a command that only say how, where or whether it runs. */
const BEFORE = /^(?:sudo|env|exec|command|call|time|nohup|then|do|else|elif|if|while|until|not|!|cross-env|cross-env-shell|dotenv|dotenvx|--)$/u;
/** What shells do by themselves, without starting anything. */
const BUILT_IN = /^(?::|\[|\[\[|alias|break|case|chcp|cls|continue|done|echo|esac|exit|export|false|fi|for|function|popd|printf|pwd|read|return|set|setlocal|shift|sleep|test|title|trap|true|type|umask|unset|wait|which|where|is-ci|is-in-ci|if-env|rem)$/iu;
const SHELL = /^(?:sh|bash|zsh|dash|ksh|fish|ash|pwsh|powershell)$/iu;
/** Runs code that's in another language, or that still has to be turned into JavaScript. */
const RUNNER = /^(?:tsx|ts-node(?:-\w+)*|jiti|esno|vite-node|babel-node|swc-node|deno|python\d?(?:\.\d+)?|py|ruby|perl|php|lua|java|wscript|cscript|osascript|coffee)$/iu;
const PACKAGE_MANAGER = /^(?:npm|pnpm|yarn|bun|npm-run-all|npm-run-all2|run-s|run-p|nr)$/u;
const RUNS_OTHERS = /^(?:npm-run-all2?|run-s|run-p|nr)$/u;
/** What these get is code that's in none of the files here. */
const GETS_MORE = /^(?:install|i|in|ins|inst|isntall|add|ci|clean-install|it|update|up|upgrade|link|rebuild|rb|dedupe|import)$/u;
const GETS_AND_RUNS = /^(?:exec|x|dlx|create|init|innit)$/u;
/** Flags of Node.js that take the word after them. */
const TAKES_FILE = /^(?:-r|--require|--import|--loader|--experimental-loader)$/u;
const TAKES_CODE = /^(?:-e|--eval|-p|--print|-pe)$/u;
const TAKES_WORD = /^(?:-C|--conditions|--env-file|--env-file-if-exists|--title|--input-type|--max-old-space-size|--stack-size|--inspect-port)$/u;
const nameOf = (word: string): string => word.split(/[\\/]/u).at(-1)!.replace(/\.(?:exe|cmd|bat|com)$/iu, '');

export function partsOf(line: string, around: Surroundings, seen: ReadonlySet<string> = new Set(), folder = ''): Parts {
  const parts: Parts = { files: [], code: [], programs: [], unread: [] };
  const add = (to: keyof Parts, what: string) => { if (!parts[to].includes(what)) parts[to].push(what); };
  const join = (more: Parts) => { for (const key of ['files', 'code', 'programs', 'unread'] as const) for (const x of more[key]) add(key, x); };
  const words = line.length > LONGEST ? line.slice(0, LONGEST) : line;
  if (line.length > LONGEST) add('unread', 'the rest of a very long command');
  const run = (name: string) => {
    if (seen.has(name)) return;
    // npm runs those with `pre` and `post` in front of the name around it.
    for (const key of [`pre${name}`, name, `post${name}`]) if (Object.hasOwn(around.scripts, key)) join(partsOf(around.scripts[key]!, around, new Set([...seen, name]), folder));
  };
  /** A file that's handed to something else than Node.js. */
  const other = (path: string) => { const it = around.find(folder, path); if (it) add('unread', it.path); else if (/^(?!https?:)[^=]*(?:[\\/]|\.\w{1,5}$)/u.test(path)) add('unread', path.slice(0, 120)); };
  const commands = commandsIn(words);
  if (commands.length >= MOST_COMMANDS) add('unread', 'the rest of a very long command');
  for (const all of commands) {
    const from = all.findIndex((w) => !BEFORE.test(w) && !/^[A-Za-z_]\w*=/u.test(w));
    if (from < 0) continue;
    const [head, ...rest] = all.slice(from) as [string, ...string[]];
    // What's in `$(…)` has commands of its own, and those come after these.
    if (head === '…') continue;
    const name = nameOf(head);
    const plain = rest.filter((w) => !w.startsWith('-'));
    if (name === 'cd' || name === 'pushd') { if (plain[0]) folder = plain[0].startsWith('/') ? folder : `${folder}${plain[0].replace(/^\.\/|\/$/gu, '')}/`; continue; }
    if (head === '.' || name === 'source') { if (plain[0]) other(plain[0]); add('programs', 'sh'); continue; }
    if (/^node(?:js)?$/iu.test(name) || (name === 'bun' && plain[0] !== undefined && /[\\/.]/u.test(plain[0]))) { nodeRuns(rest); continue; }
    if (PACKAGE_MANAGER.test(name)) {
      if (RUNS_OTHERS.test(name)) { for (const w of plain) run(w); continue; }
      const [what, ...more] = plain;
      if (what === undefined) { if (name === 'yarn') add('programs', 'yarn install'); continue; }
      if (/^(?:run|run-script|rum|urn)$/u.test(what)) { if (more[0]) run(more[0]); } else if (GETS_AND_RUNS.test(what)) add('programs', 'npx'); else if (GETS_MORE.test(what)) add('programs', `${name} install`);
      else if (/^(?:test|start|stop|restart)$/u.test(what) || (name !== 'npm' && Object.hasOwn(around.scripts, what))) run(what); else add('programs', name);
      continue;
    }
    if (/^(?:npx|pnpx|bunx)$/u.test(name)) { add('programs', 'npx'); continue; }
    if (SHELL.test(name) || /^cmd$/iu.test(name)) {
      const at = rest.findIndex((w) => /^(?:-\w*c|-Command|\/[cCkK])$/u.test(w));
      add('programs', name);
      if (at >= 0) join(partsOf(/^cmd$/iu.test(name) ? rest.slice(at + 1).join(' ') : rest[at + 1] ?? '', around, seen, folder)); else if (plain[0]) other(plain[0]);
      continue;
    }
    if (RUNNER.test(name)) { add('programs', name); for (const w of plain) other(w); continue; }
    if (BUILT_IN.test(name)) continue;
    const own = /[\\/]/u.test(head) || around.find(folder, `./${head}`) ? around.find(folder, head) : null;
    if (own) add(own.isScript || /\.[cm]?js$/iu.test(own.path) ? 'files' : 'unread', own.path); else if (/^[\w@][\w.+@-]{0,80}$/u.test(name)) add('programs', name); else add('unread', all.join(' ').slice(0, 80));
  }
  return parts;

  function nodeRuns(args: string[]): void {
    // It takes a file for JavaScript whatever it ends in.
    const file = (path: string) => { const it = around.find(folder, path); if (it) add('files', it.path); else add('unread', path.slice(0, 120)); };
    for (let i = 0; i < args.length; i++) {
      const [flag, value] = /^(--?[\w-]+)=(.*)$/su.exec(args[i]!)?.slice(1) ?? [args[i]!, undefined];
      const next = () => value ?? args[++i];
      if (TAKES_CODE.test(flag!)) { const code = next(); if (code) add('code', code); return; }
      if (TAKES_FILE.test(flag!)) { const path = next(); if (path && /^[./]/u.test(path)) file(path); } else if (TAKES_WORD.test(flag!)) next(); else if (!flag!.startsWith('-')) { file(args[i]!); return; }
    }
    if (!args.some((a) => /^(?:-v|--version|-h|--help|--check)$/u.test(a))) add('unread', 'the code that node is handed by another command');
  }
}

/** The commands that node-gyp runs while it gets ready and while it builds: `<!(node find-sdk.js)` and `"action": ["python", "make.py"]`. */
export function commandsInGyp(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/<!@?\(/gu)) {
    let depth = 1;
    let i = m.index + m[0].length;
    const from = i;
    for (; i < text.length && depth > 0 && i - from < 4_000; i++) if (text[i] === '(') depth++; else if (text[i] === ')') depth--;
    found.push(text.slice(from, i - 1).replace(/\\(["'\\])/gu, '$1'));
    if (found.length > 200) break;
  }
  for (const m of text.matchAll(/["']action["']\s*:\s*\[([^\]]{0,4000})\]/gu)) { const words = [...m[1]!.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/gu)].map((w) => w[1] ?? w[2]!); if (words.length && found.length <= 200) found.push(words.map((w) => (/^[\w./:@=-]+$/u.test(w) ? w : `'${w.replaceAll("'", '')}'`)).join(' ')); }
  // Where the headers of these two lie is what nearly every one of them asks.
  return found.filter((x) => !/^node\s+-\w+\s+["']?\s*(?:console\.log\()?\s*require\((["'])(?:nan|node-addon-api)\1\)(?:\.\w+)?\)?;?\s*["']?$/u.test(x.trim()));
}
