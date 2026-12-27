// What code does that any program could, apart from starting programs and asking servers, which the finder knows: it runs
// text as code, names places where somebody's keys are, or looks for them among what a computer tells every program.
import type { Finder, Range } from './finder.js';
import { bare } from './sinks.js';
import { isFunction, type Js, type JsFile } from './scope.js';

/** `of`: which place or which name it is. */
export interface OnComputer { member: 'eval' | 'download and run' | 'secret place' | 'environment' | 'scrambled'; of: string | null; at: Range }

/** Places on a computer where passwords and keys are kept, by names that nothing else has. */
const SECRET_PLACES: [name: string, is: RegExp][] = [
  ['.ssh', /["'`\\/]\.ssh\b(?!\.)|\bid_(?:rsa|ed25519|ecdsa)\b/u], ['.aws', /["'`\\/]\.aws["'`\\/]/u], ['.kube', /["'`\\/]\.kube["'`\\/]/u], ['.gnupg', /["'`\\/]\.gnupg\b/u], ['.git-credentials', /\.git-credentials\b/u], ['.netrc', /["'`\\/][._]netrc\b/u],
  ['.npmrc', /["'`\\/]\.npmrc\b/u], ['.docker', /["'`\\/]\.docker["'`\\/]/u], ['a browser’s passwords', /["'`\\/]Login Data["'`]|\blogins\.json\b|\bkey4\.db\b/u], ['a wallet', /\bwallet\.dat\b/u],
];
/** A script from the internet that's run without a look at it: `curl … | sh`. */
export const DOWNLOADS_AND_RUNS = /\b(?:curl|wget)\b[^"'`\n]{0,200}\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b|\b(?:irm|iwr|Invoke-(?:WebRequest|RestMethod)|DownloadString)\b[^"'`\n]{0,200}\|\s*(?:iex|Invoke-Expression)\b|\b(?:iex|Invoke-Expression)\s*[("'&$][^\n]{0,80}\b(?:irm|iwr|DownloadString|Invoke-(?:WebRequest|RestMethod))\b/iu;
/** Every program is told these, and on the computers that build software there are keys among them. */
const KEYS = /\bprocess\.env(?:\.|\[\s*["'])([A-Z][A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY|API_?KEY|CREDENTIALS?))\b/gu;
/** Names that a tool makes up to hide what the code does. */
const MADE_UP = /\b_0x[0-9a-f]{4,8}\b/gu;
const MANY_MADE_UP = 30;

/** Each thing once for each file. */
export function onComputer(finder: Finder): OnComputer[] {
  const { values } = finder;
  const found: OnComputer[] = [];
  // Where a program is started, on the spot or through a function of the app's own.
  const runs = new Set(finder.found.flatMap((f) => (f.sink.what === 'program' ? [`${f.at.file}:${f.at.start.line}:${f.at.start.column}`] : [])));
  for (const file of finder.files) {
    const seen = new Set<string>();
    const add = (member: OnComputer['member'], from: number, to: number, of: string | null = null) => { const key = `${member} ${of}`; if (seen.has(key)) return; seen.add(key); found.push({ member, of, at: { file: file.path, start: file.place(from), end: file.place(to) } }); };
    const first = (pattern: RegExp) => pattern.exec(file.code);
    for (const { node: c, scope } of file.calls) {
      const args = c['arguments'] as Js[];
      const value = values.of(bare(c['callee']), scope, file);
      // The line has to be what's handed over. In a message next to it, it's there to be read.
      const start = runs.size ? file.place(c.start) : null;
      if (start && runs.has(`${file.path}:${start.line}:${start.column}`)) for (const a of args.slice(0, 3)) {
        const m = isFunction(a) ? null : DOWNLOADS_AND_RUNS.exec(file.code.slice(a.start, Math.min(a.end, a.start + 20_000)));
        if (m) { add('download and run', a.start + m.index, a.start + m.index + m[0].length); break; }
      }
      if (value?.t === 'page' && /^(?:eval|Function)$/u.test(value.path.join('.'))) {
        // `Function('return this')()` is how packed code gets at the page. What it runs is written right there.
        if (args.length && !args.every((a) => values.of(a, scope, file)?.t === 'text')) add('eval', c.start, c.end);
      } else if (value?.t === 'outside' && value.module === 'vm' && /^(?:runIn\w*Context|Script|compileFunction)$/u.test(value.path[0] ?? '')) add('eval', c.start, c.end);
      // All of them at once in one text is for sending or keeping them. A program that's started gets them as they are.
      else if ((value?.t === 'page' && value.path.join('.') === 'JSON.stringify') || (value?.t === 'outside' && /^(?:querystring|util)$/u.test(value.module) && /^(?:stringify|inspect)$/u.test(value.path[0] ?? ''))) { if (args[0] && hasAll(args[0], file)) add('environment', c.start, c.end, 'all'); }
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
