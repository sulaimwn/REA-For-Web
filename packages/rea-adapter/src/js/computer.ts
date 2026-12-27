// What code does that any program could, apart from starting programs and asking servers, which the finder knows: it runs
// text as code, names places where somebody's keys are, or looks for them among what a computer tells every program.
import type { Finder, Range } from './finder.js';
import { called } from './sinks.js';
import { isFunction, type Js, type JsFile, type Scope } from './scope.js';
import type { Values } from './values.js';

/** `of`: which place or which name it is. */
export interface OnComputer { member: 'eval' | 'download and run' | 'secret place' | 'environment' | 'scrambled'; of: string | null; at: Range }

/** Places on a computer where passwords and keys are kept, by names that nothing else has. */
const SECRET_PLACES: [name: string, is: RegExp][] = [
  ['.ssh', /["'`\\/]\.ssh\b(?!\.)|\bid_(?:rsa|ed25519|ecdsa)\b/u], ['.aws', /["'`\\/]\.aws["'`\\/]/u], ['.kube', /["'`\\/]\.kube["'`\\/]/u], ['.gnupg', /["'`\\/]\.gnupg\b/u], ['.git-credentials', /\.git-credentials\b/u], ['.netrc', /["'`\\/][._]netrc\b/u],
  ['.npmrc', /["'`\\/]\.npmrc\b/u], ['.docker', /["'`\\/]\.docker["'`\\/]/u], ['a browser’s passwords', /["'`\\/]Login Data["'`]|\blogins\.json\b|\bkey4\.db\b/u], ['a wallet', /\bwallet\.dat\b/u],
];
const RUNS = String.raw`(?:(?:ba|z|da|k)?sh|node|python3?|perl|ruby|php|pwsh|powershell|source)`;
/** A script from the internet that's run without a look at it: `curl … | sh`, `bash -c "$(curl …)"`, `curl -o x … && sh x`, and PowerShell's ways. Only for lines that something runs: a message can say the same. */
export const DOWNLOADS_AND_RUNS = new RegExp([
  String.raw`\b(?:curl|wget)\b[^|\n]{0,300}\|\s*(?:sudo\s+(?:-\w+\s+)?)?(?:/[\w/]{0,40}/)?${RUNS}\b`, String.raw`\b(?:${RUNS}|eval)\b[^\n|;]{0,60}(?:\$\(|<\(|\x60)\s*(?:curl|wget)\b`,
  String.raw`\b(?:curl|wget)\b[^\n]{0,200}\s(?:-[oO]|--output(?:-document)?)[ =]?\s*(["']?)([\w./~$-]{1,80})\1[^\n]{0,200}(?:&&|;|\|\|)[^\n]{0,80}\b${RUNS}\s+\2`,
  String.raw`\b(?:irm|iwr|Invoke-(?:WebRequest|RestMethod)|DownloadString)\b[^\n]{0,200}\|\s*(?:iex|Invoke-Expression)\b`, String.raw`\b(?:iex|Invoke-Expression)\s*[("'&$][^\n]{0,80}\b(?:irm|iwr|DownloadString|Invoke-(?:WebRequest|RestMethod))\b`,
].join('|'), 'iu');
/** Every program is told these, and on the computers that build software there are keys among them. */
const KEYS = /\bprocess\.env(?:\.|\[\s*["'])([A-Z][A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY|API_?KEY|CREDENTIALS?))\b/gu;
/** Names that a tool makes up to hide what the code does. */
const MADE_UP = /\b_0x[0-9a-f]{4,8}\b/gu;
const MANY_MADE_UP = 30;

/** What a call does with the computer, by itself: it runs text as code, or puts everything that programs are told into one text. */
export const onComputerBy = (values: Values) => (callee: Js, scope: Scope, file: JsFile, call: Js): { module: 'computer'; member: string } | null => {
  const value = values.of(callee, scope, file);
  const args = call['arguments'] as Js[];
  // `(0, eval)(code)` is `eval`, and so is what's compiled for a module by hand.
  if (value?.t === 'page' && /^(?:eval|Function)$/u.test(value.path.join('.'))) return args.length && !args.every((a) => values.of(a, scope, file)?.t === 'text') ? { module: 'computer', member: 'eval' } : null;
  if (value?.t === 'outside' && value.module === 'vm' && /^(?:runIn\w*Context|Script|compileFunction|SourceTextModule)$/u.test(value.path[0] ?? '')) return { module: 'computer', member: 'eval' };
  if (callee.type === 'MemberExpression' && !callee['computed'] && callee['property'].name === '_compile') return { module: 'computer', member: 'eval' };
  // All of them at once in one text is for sending or keeping them. A program that's started gets them as they are.
  if (((value?.t === 'page' && value.path.join('.') === 'JSON.stringify') || (value?.t === 'outside' && /^(?:querystring|util)$/u.test(value.module) && /^(?:stringify|inspect)$/u.test(value.path[0] ?? ''))) && args[0] && hasAll(args[0], file)) return { module: 'computer', member: 'environment(all)' };
  return null;
};

/** Each thing once for each file. */
export function onComputer(finder: Finder): OnComputer[] {
  const by = onComputerBy(finder.values);
  const found: OnComputer[] = [];
  // Where a program is started, on the spot or through a function of the app's own.
  const placed = ({ file, start }: Range) => `${file}:${start.line}:${start.column}`;
  const runs = new Set([...finder.found.flatMap((f) => (f.sink.what === 'program' ? [placed(f.at)] : [])), ...finder.unnamed.map((u) => placed(u.at))]);
  for (const file of finder.files) {
    const seen = new Set<string>();
    const add = (member: OnComputer['member'], from: number, to: number, of: string | null = null) => { const key = `${member} ${of}`; if (seen.has(key)) return; seen.add(key); found.push({ member, of, at: { file: file.path, start: file.place(from), end: file.place(to) } }); };
    const first = (pattern: RegExp) => pattern.exec(file.code);
    for (const { node: c, scope } of file.calls) {
      const args = c['arguments'] as Js[];
      // The line has to be what's handed over. In a message next to it, it's there to be read.
      const start = runs.size ? file.place(c.start) : null;
      if (start && runs.has(`${file.path}:${start.line}:${start.column}`)) for (const a of args.slice(0, 3)) {
        const m = isFunction(a) ? null : DOWNLOADS_AND_RUNS.exec(file.code.slice(a.start, Math.min(a.end, a.start + 20_000)));
        if (m) { add('download and run', a.start + m.index, a.start + m.index + m[0].length); break; }
      }
      const does = by(called(c).callee, scope, file, c)?.member;
      if (does) add(does === 'eval' ? 'eval' : 'environment', c.start, c.end, does === 'eval' ? null : 'all');
    }
    for (const m of file.code.matchAll(KEYS)) add('environment', m.index, m.index + m[0].length, m[1]);
    for (const [name, pattern] of SECRET_PLACES) { const m = first(pattern); if (m) add('secret place', m.index, m.index + m[0].length, name); }
    const hidden = file.code.match(MADE_UP);
    if (hidden && hidden.length >= MANY_MADE_UP) { const m = /\b_0x[0-9a-f]{4,8}\b/u.exec(file.code)!; add('scrambled', m.index, m.index + m[0].length); }
  }
  return found;
}
/** `process.env`, by itself or as a part of what's put into the text. */
const hasAll = (e: Js, file: JsFile): boolean => /\bprocess\.env\b(?!\s*(?:\?\.|\.|\[))/u.test(file.code.slice(e.start, Math.min(e.end, e.start + 2_000)));
