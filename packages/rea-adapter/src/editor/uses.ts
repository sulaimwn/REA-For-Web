// What an extension's code asks of the editor and of the computer, call by call: `vscode.window.createTerminal`, a
// listener for what's typed, a key it keeps. Programs that it runs and addresses that it asks come from the finder.
import type { Code, Finder, Range } from '../js/finder.js';
import { children, isFunction, type Js, type JsFile, type Scope } from '../js/scope.js';

/** `editor`: one of the editor's functions. `computer`: something that any program could do. `of`: what it's for, where that says something: \`github\` for an account. */
export interface Asks { on: 'editor' | 'computer'; member: string; of: string | null; at: Range }
export interface Listens { event: string; at: Range; code: Code | null }
export interface Keeps { name: string; as: 'secret' | 'state'; at: Range }

const bare = (e: Js): Js => (e.type === 'ChainExpression' ? e['expression'] : e);
/** Functions whose first text says whom or what it's about. */
const OF_WHAT = /^(?:authentication\.getSession|authentication\.registerAuthenticationProvider|lm\.registerTool|chat\.createChatParticipant|window\.register(?:TreeDataProvider|WebviewViewProvider|CustomEditorProvider)|window\.create(?:TreeView|WebviewPanel)|workspace\.register(?:TextDocumentContent|FileSystem)Provider)$/u;
/** Places on a computer where passwords and keys are kept, by names that nothing else has. */
const SECRET_PLACES: [name: string, is: RegExp][] = [
  ['.ssh', /["'`\\/]\.ssh\b(?!\.)|\bid_(?:rsa|ed25519|ecdsa)\b/u], ['.aws', /["'`\\/]\.aws["'`\\/]/u], ['.kube', /["'`\\/]\.kube["'`\\/]/u], ['.gnupg', /["'`\\/]\.gnupg\b/u], ['.git-credentials', /\.git-credentials\b/u], ['.netrc', /["'`\\/][._]netrc\b/u],
  ['.npmrc', /["'`\\/]\.npmrc\b/u], ['.docker', /["'`\\/]\.docker["'`\\/]/u], ['a browser’s passwords', /["'`\\/]Login Data["'`]|\blogins\.json\b|\bkey4\.db\b/u], ['a wallet', /\bwallet\.dat\b/u],
];

/** Places that belong to the extension itself: what it came with, and what the editor keeps for it. */
const OWN_PLACE = /^(?:extensionUri|extensionPath|globalStorageUri|globalStoragePath|storageUri|storagePath|logUri|logPath|asAbsolutePath|__dirname)$/u;
/** Functions that are told which file they're for. */
const FOR_A_FILE = /^workspace\.(?:fs\.\w+|openTextDocument)$/u;
/** A script from the internet that's run without a look at it: `curl … | sh`. */
const DOWNLOADS_AND_RUNS = /\b(?:curl|wget)\b[^"'`\n]{0,200}\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b|\b(?:irm|iwr|Invoke-(?:WebRequest|RestMethod)|DownloadString)\b[^"'`\n]{0,200}\|\s*(?:iex|Invoke-Expression)\b|\b(?:iex|Invoke-Expression)\s*[("'&$][^\n]{0,80}\b(?:irm|iwr|DownloadString|Invoke-(?:WebRequest|RestMethod))\b/iu;

export class Uses {
  readonly asks: Asks[] = [];
  readonly listens: Listens[] = [];
  readonly keeps: Keeps[] = [];
  constructor(private readonly finder: Finder) {}
  private range(from: number, to: number, file: JsFile): Range { return { file: file.path, start: file.place(from), end: file.place(to) }; }

  run(): this {
    const { values } = this.finder;
    // Where a program is started, on the spot or through a function of the extension's own.
    const runs = new Set(this.finder.found.flatMap((f) => (f.sink.what === 'program' ? [`${f.at.file}:${f.at.start.line}:${f.at.start.column}`] : [])));
    for (const file of this.finder.files) {
      const seen = new Set<string>();
      const add = (on: Asks['on'], member: string, at: Range, of: string | null = null) => { const key = `${on} ${member} ${of ?? ''}`; if (!seen.has(key)) { seen.add(key); this.asks.push({ on, member, of, at }); } };
      for (const { node: c, scope } of file.calls) {
        const callee = bare(c['callee']);
        const args = c['arguments'] as Js[];
        const at = () => this.range(c.start, c.end, file);
        const value = values.of(callee, scope, file);
        // The line has to be what's handed over. In a message next to it, it's there to be read.
        const start = runs.size ? file.place(c.start) : null;
        if (start && runs.has(`${file.path}:${start.line}:${start.column}`)) for (const a of args.slice(0, 3)) {
          const m = isFunction(a) ? null : DOWNLOADS_AND_RUNS.exec(file.code.slice(a.start, Math.min(a.end, a.start + 20_000)));
          if (m) { add('computer', 'download and run', this.range(a.start + m.index, a.start + m.index + m[0].length, file)); break; }
        }
        if (value?.t === 'outside' && value.module === 'vscode') this.editor(value.path, c, args, scope, file, add);
        else if (value?.t === 'page' && /^(?:eval|Function)$/u.test(value.path.join('.'))) {
          // `Function('return this')()` is how packed code gets at the page. What it runs is written right there.
          if (args.length && !args.every((a) => values.of(a, scope, file)?.t === 'text')) add('computer', 'eval', at());
        } else if (value?.t === 'outside' && value.module === 'vm' && /^(?:runIn\w*Context|Script|compileFunction)$/u.test(value.path[0] ?? '')) add('computer', 'eval', at());
        this.kept(callee, c, args, scope, file);
      }
      for (const [pattern, member] of [[/\.env\??\.machineId\b/u, 'env.machineId']] as const) { const m = pattern.exec(file.code); if (m) add('editor', member, this.range(m.index, m.index + m[0].length, file)); }
      for (const [name, pattern] of SECRET_PLACES) { const m = pattern.exec(file.code); if (m) add('computer', 'secret place', this.range(m.index, m.index + m[0].length, file), name); }
    }
    return this;
  }

  private text(e: Js | undefined, scope: Scope, file: JsFile): string | null { const v = e ? this.finder.values.of(e, scope, file) : null; return v?.t === 'text' && v.text.length <= 120 ? v.text : null; }
  private editor(path: string[], c: Js, args: Js[], scope: Scope, file: JsFile, add: (on: Asks['on'], member: string, at: Range, of?: string | null) => void): void {
    const at = this.range(c.start, c.end, file);
    const member = path.join('.');
    // Commands and the programs in them have a place of their own.
    if (!path.length || path[0] === 'commands' || path.length > 6) return;
    if (/^on[A-Z]/u.test(path.at(-1)!) && c.type === 'CallExpression') { this.listens.push({ event: member, at, code: this.finder.functionAt(args[0], scope, file) }); return; }
    // What it does with its own files is nobody's business but its own.
    if (FOR_A_FILE.test(member) && this.isOwn(args[0], scope)) return;
    add('editor', member, at, OF_WHAT.test(member) ? this.text(args[0], scope, file) : null);
  }
  /** An address made from a folder of the extension's own, however many steps before. */
  private isOwn(e: Js | null | undefined, scope: Scope, depth = 0): boolean {
    if (!e || depth > 8) return false;
    if (e.type === 'Identifier') { if (OWN_PLACE.test(e['name'])) return true; const b = scope.find(e['name']); return Boolean(b?.init) && !isFunction(b!.init) && this.isOwn(b!.init, b!.scope, depth + 1); }
    if (e.type === 'MemberExpression' && !e['computed'] && OWN_PLACE.test(e['property'].name)) return true;
    return !isFunction(e) && children(e).some((x) => this.isOwn(x, scope, depth + 1));
  }
  /** `context.secrets.store('token', …)`, `context.globalState.update('seen', …)`. Where `context` comes from can't be followed, and nothing else is called like that. */
  private kept(callee: Js, c: Js, args: Js[], scope: Scope, file: JsFile): void {
    if (callee.type !== 'MemberExpression' || callee['computed']) return;
    const on = bare(callee['object']);
    const name = on.type === 'MemberExpression' && !on['computed'] ? on['property'].name as string : on.type === 'Identifier' ? on['name'] as string : '';
    const verb = callee['property'].name as string;
    const as = /^_?secrets?(?:Storage)?$/u.test(name) && /^(?:get|store|delete)$/u.test(verb) ? 'secret' : /^_?(?:global|workspace)State$/u.test(name) && /^(?:get|update)$/u.test(verb) ? 'state' : null;
    const key = as && this.text(args[0], scope, file);
    if (as && key && !this.keeps.some((k) => k.name === key && k.as === as && k.at.file === file.path)) this.keeps.push({ name: key, as, at: this.range(c.start, c.end, file) });
  }
}
