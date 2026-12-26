// Packed code, laid out the way a person would write it. Most apps ship their scripts as one endless line. Only white
// space is added or left out here: every other character stays, in its order. What's given is a piece of a file that may
// begin and end anywhere, so nothing in here may rely on brackets that match.

type Kind = 'word' | 'mark' | 'text' | 'comment';
interface Token { kind: Kind; text: string; at: number }
/** One line of the layout, in three parts, with the place that was asked for in the middle. */
export interface Unfolded { before: string; hit: string; after: string }

const MARKS = />>>=|\.\.\.|===|!==|\*\*=|<<=|>>=|>>>|&&=|\|\|=|\?\?=|=>|==|!=|<=|>=|&&|\|\||\?\?|\?\.(?!\d)|\+\+|--|\*\*|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|<<|>>|[^\s]/uy;
const WORD = /[\w$#@\u0080-\uffff\\]+/uy;
/** `1.5`, `.5e-3`, `5.`, `0x1f`, `10n`. */
const NUMBER = /0[xob][\da-f_]+n?|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:e[+-]?\d+)?n?/iuy;
const PATTERN = /\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/uy;
/** Words that an expression can follow. After any other, a slash divides. */
const BEFORE_VALUE = /^(?:return|typeof|case|in|of|delete|void|throw|new|await|yield|else|do|instanceof|extends|default)$/u;
/** Words with a space before the bracket that follows. After any other, a bracket is a call. */
const SPACED = /^(?:if|for|while|switch|catch|with|return|typeof|case|in|of|delete|void|throw|new|await|yield|else|do|instanceof|async|function|const|let|var|extends|default|import|export|from|as)$/u;

function endOfText(code: string, i: number): number {
  const quote = code[i]!;
  for (i++; i < code.length; i++) if (code[i] === '\\') i++; else if (code[i] === quote) return i + 1; else if (code[i] === '\n') return i;
  return code.length;
}
/** Nobody writes templates inside templates this deep, but a file may be made to. */
const DEEP = 40;
function endOfTemplate(code: string, i: number, depth: number): number {
  for (i++; i < code.length; i++) {
    if (code[i] === '\\') i++;
    else if (code[i] === '`') return i + 1;
    else if (code[i] === '$' && code[i + 1] === '{') i = endOfHole(code, i + 2, depth + 1) - 1;
  }
  return code.length;
}
/** The end of what's between `${` and `}`. That's code like any other, with texts and patterns that may hold brackets and quotes. */
function endOfHole(code: string, i: number, depth: number): number {
  if (depth > DEEP) return code.length;
  let open = 1;
  for (const t of tokens(code, i, depth)) if (t.kind === 'mark') { if (t.text === '{') open++; else if (t.text === '}' && --open === 0) return t.at + 1; }
  return code.length;
}

export function* tokens(code: string, from: number, depth = 0): Generator<Token> {
  let last: Token | null = null;
  let before: Token | null = null;
  // Whether each open round bracket belongs to an `if (…)`, which a pattern can follow. After a call's, a slash divides.
  const asks: boolean[] = [];
  let hasAsked = false;
  for (let i = from; i < code.length;) {
    const c = code[i]!;
    if (/\s/u.test(c)) { i++; continue; }
    const sticky = (pattern: RegExp) => { pattern.lastIndex = i; return pattern.exec(code)?.[0] ?? null; };
    let [kind, text]: [Kind, string | null] = ['mark', null];
    if (c === '"' || c === "'") [kind, text] = ['text', code.slice(i, endOfText(code, i))];
    else if (c === '`') [kind, text] = ['text', code.slice(i, endOfTemplate(code, i, depth))];
    else if (c === '/' && (code[i + 1] === '*' || code[i + 1] === '/')) { const end = code.indexOf(code[i + 1] === '*' ? '*/' : '\n', i + 2); [kind, text] = ['comment', code.slice(i, end < 0 ? code.length : code[i + 1] === '*' ? end + 2 : end)]; }
    else if (c === '/' && (!last || (last.kind === 'mark' ? !/^[)\]}]$|^(?:\+\+|--)$/u.test(last.text) || (last.text === ')' && hasAsked) : last.kind === 'word' && BEFORE_VALUE.test(last.text)))) { text = sticky(PATTERN); if (text) kind = 'text'; }
    if (text === null) { text = (/[\d.]/u.test(c) ? sticky(NUMBER) : null) ?? sticky(WORD); if (text) kind = 'word'; }
    text ??= sticky(MARKS) ?? c;
    const token: Token = { kind, text, at: i };
    if (kind !== 'comment') {
      if (text === '(') asks.push(last?.kind === 'word' && /^(?:if|while|for|with)$/u.test(last.text) && before?.text !== '.' && before?.text !== '?.');
      else if (text === ')') hasAsked = asks.pop() ?? false;
      [before, last] = [last, token];
    }
    yield token;
    i += text.length;
  }
}

const OPENS: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}' };
const isOpen = (t: Token) => t.kind === 'mark' && t.text in OPENS;
const isClose = (t: Token) => t.kind === 'mark' && /^[)\]}]$/u.test(t.text);
/** What a pair of brackets holds: statements, the members of a class or an object, or values. */
type Holds = 'statements' | 'object' | 'values' | 'for';

/** Whether a `{` begins a block, by what's before it. */
function blockAfter(t: Token | undefined): boolean {
  if (!t) return true;
  if (t.kind === 'mark') return /^(?:\)|=>|;|\{|\})$/u.test(t.text);
  return t.kind === 'word' && !/^(?:return|typeof|case|in|of|delete|void|throw|new|await|yield|instanceof|default|extends|import|export|const|let|var)$/u.test(t.text);
}

/** What a statement can begin with that everything after its commas belongs to: `let a = 1, b = 2`, `if (x) one(), two()`. */
const HOLDS_A_LIST = /^(?:let|const|var|return|throw|if|else|for|while|do)$/u;
/** The colon after a `case`, and not the one of `a ? b : c` or `{ a: b }`. */
const endsCase = (all: readonly Token[], i: number) => all[i]?.text === ':' && all.slice(Math.max(0, i - 12), i).some((x) => x.kind === 'word' && (x.text === 'case' || x.text === 'default'));

/** How wide a bracket's contents may be to stay on its line. The panel that shows them has room for about 45 letters. */
const WIDE = { statements: 44, object: 52, values: 64 };
/** Around these a space on both sides. The ones that can also stand in front of a value are told apart by what's before them. */
const BETWEEN = /^(?:=>|[=!]==?|<=?|>=?|&&|\|\||\?\?|\*\*|<<|>>>?|[*/%&|^]|(?:\*\*|<<|>>>?|&&|\|\||\?\?|[-+*/%&|^])?=|\?)$/u;

interface Open {
  holds: Holds;
  /** On lines of its own. */
  isWide: boolean;
  indent: number;
  /** Question marks still waiting for their colon. */
  asked: number;
  /** Under a `case`. */
  extra: number;
  /** The next word begins a statement. */
  isNew: boolean;
  /** This statement is a list, such as `let a = 1, b = 2`. What follows the first comma hangs under it. */
  isList: boolean;
}

/** Names this short are what packers make up. The next build deals them out anew. */
const MADE_UP = /^(?!(?:if|do|in|of|as|for|let|var|new|try|get|set|NaN)$)[A-Za-z_$][\w$]{0,2}$/u;
/** Numbers that a tool gives every build anew: `8f3a74ef-799c-4c76-918a-4c1b5b114ed8`. */
const MARKS_OF_A_BUILD = /[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}|(?<![\da-z])(?=[\da-f]*\d)(?=\d*[a-f])[\da-f]{16,}(?![\da-z])/giu;
/** What a token is known by when two builds are held against each other: made-up names and the numbers of packed modules are all alike. */
function keyOf(t: Token, last: Token | undefined, next: Token | undefined, holds: Holds, before: Token | undefined): string {
  if (t.kind === 'text') return t.text.length < 16 ? t.text : t.text.replace(MARKS_OF_A_BUILD, '…');
  if (t.kind !== 'word') return t.text;
  const isKey = next?.text === ':' && holds === 'object';
  if (/^\d{2,6}$/u.test(t.text) && (isKey || (last?.text === '(' && next?.text === ')' && before?.kind === 'word' && before.text.length < 3))) return '#';
  return MADE_UP.test(t.text) && last?.text !== '.' && last?.text !== '?.' && !isKey ? '_' : t.text;
}

/** The tokens as lines. Each piece knows whether it's part of the place that was asked for. */
function layout(all: readonly Token[], [from, to]: readonly [number, number]): { indent: number; pieces: { text: string; isHit: boolean; key: string }[] }[] {
  // Where each bracket closes, how wide it is in one line, and how wide without what's in blocks on lines of their own.
  const holds = new Map<number, Holds>();
  const width = new Map<number, number>();
  /** Brackets with more than one thing in them. A single one isn't pushed apart: `send({`. */
  const several = new Set<number>();
  const stack: { i: number; at: number; hasBlock: boolean }[] = [];
  let sum = 0;
  all.forEach((t, i) => {
    if (isClose(t)) {
      const open = stack.pop();
      if (open) {
        const wide = sum - open.at;
        // A block with a block on lines of its own inside can't be on one.
        width.set(open.i, holds.get(open.i) === 'statements' && open.hasBlock ? 1_000 : wide);
        // A function's body or a big object doesn't push what's around it apart: `on('x', () => {` stays one line.
        const of = holds.get(open.i)!;
        const inside = (of === 'statements' && (wide > WIDE.statements || open.hasBlock)) || (of === 'object' && wide > WIDE.object);
        if (inside) { sum = open.at + 2; if (stack.length) stack.at(-1)!.hasBlock = true; } else if (open.hasBlock && stack.length) stack.at(-1)!.hasBlock = true;
      }
    }
    if (t.kind === 'mark' && t.text === ',' && stack.length) several.add(stack.at(-1)!.i);
    if (isOpen(t)) {
      const before = all[i - 1];
      holds.set(i, t.text === '{' ? (blockAfter(before) || endsCase(all, i - 1) ? 'statements' : 'object') : t.text === '(' && before?.text === 'for' ? 'for' : 'values');
      stack.push({ i, at: sum + 1, hasBlock: false });
    }
    sum += t.text.length + 1;
  });
  // What isn't closed here goes on for longer than there's room for.
  for (const { i, at } of stack) width.set(i, Math.max(sum - at, holds.get(i) === 'values' ? 0 : 1_000));

  const lines: ReturnType<typeof layout> = [{ indent: 0, pieces: [] }];
  const opened: Open[] = [{ holds: 'statements', isWide: true, indent: 0, asked: 0, extra: 0, isNew: true, isList: false }];
  const here = () => opened.at(-1)!;
  const line = () => lines.at(-1)!;
  const put = (text: string, isHit: boolean, key = text) => { line().pieces.push({ text, isHit, key }); };
  const newLine = (indent = here().indent + here().extra) => { if (line().pieces.length) lines.push({ indent, pieces: [] }); else line().indent = indent; };
  all.forEach((t, i) => {
    const [last, next] = [all[i - 1], all[i + 1]];
    const isHit = t.at < to && t.at + t.text.length > from;
    const isMark = t.kind === 'mark';
    if (isClose(t) && opened.length > 1) {
      const { isWide, indent, holds: held } = opened.pop()!;
      if (isWide) newLine(indent - 1);
      else if (t.text === '}' && last && !isOpen(last)) put(' ', false);
      put(t.text, isHit);
      if (held === 'statements' && here().holds === 'statements' && next && !(next.kind === 'word' && /^(?:else|catch|finally|while|from)$/u.test(next.text)) && !(next.kind === 'mark' && /^(?:[)\],;.(]|\?\.|\?|:|&&|\|\||\?\?|[=!]==?)$/u.test(next.text))) { newLine(); here().isNew = true; }
      return;
    }
    const { holds: held } = here();
    // A new line for every `case`, with what it does under it.
    if (held === 'statements' && t.kind === 'word' && (t.text === 'case' || (t.text === 'default' && next?.text === ':'))) { here().extra = 0; newLine(); }
    if (here().isNew && t.kind !== 'comment') { here().isNew = false; here().isList = t.kind === 'word' && HOLDS_A_LIST.test(t.text); }
    if (line().pieces.length && last && spaceBetween(last, t, all[i - 2], here())) put(' ', isHit && last.at + last.text.length > from && last.at < to);
    put(t.text, isHit, keyOf(t, last, next, held, all[i - 2]));
    if (t.kind === 'comment') { if (t.text.startsWith('//') || held === 'statements') newLine(); return; }
    if (!isMark) return;
    if (isOpen(t)) {
      const inside = holds.get(i)!;
      const wide = width.get(i) ?? 0;
      const isEmpty = next !== undefined && isClose(next);
      const isWide = !isEmpty && inside !== 'for' && wide > WIDE[inside] && (inside !== 'values' || several.has(i));
      const indent = line().indent + 1;
      opened.push({ holds: inside, isWide, indent, asked: 0, extra: 0, isNew: inside === 'statements', isList: false });
      if (isWide) newLine(indent);
      return;
    }
    if (t.text === '?') here().asked++;
    else if (t.text === ':') { if (here().asked) here().asked--; else if (held === 'statements' && endsCase(all, i)) { here().extra = 1; here().isNew = true; newLine(); } }
    else if (t.text === ';' && held !== 'for') { here().isNew = true; if (here().isWide) newLine(); }
    else if (t.text === ',' && here().isWide) newLine(here().indent + here().extra + (here().isList ? 1 : 0));
  });
  while (lines.length > 1 && !line().pieces.length) lines.pop();
  return lines;
}

function spaceBetween(a: Token, b: Token, before: Token | undefined, { holds, asked }: Open): boolean {
  if (a.kind === 'comment' || b.kind === 'comment') return true;
  const [isA, isB] = [a.kind === 'mark', b.kind === 'mark'];
  /** A sign in front of a value, as in `-1` or `!done`. */
  const isSign = (t: Token, last: Token | undefined) => t.kind === 'mark' && (/^[!~]$/u.test(t.text) || (/^(?:[-+]|\+\+|--)$/u.test(t.text) && (!last || (last.kind === 'mark' ? !isClose(last) : last.kind === 'word' && BEFORE_VALUE.test(last.text)))));
  if (isA && /^(?:[([.]|\?\.|\.\.\.)$/u.test(a.text)) return false;
  if (isSign(a, before)) return false;
  if (isB) {
    if (/^(?:[)\],;.]|\?\.)$/u.test(b.text)) return false;
    if (b.text === '(') return isA ? !/^[)\]}]$/u.test(a.text) : a.kind === 'word' && SPACED.test(a.text) && a.text !== 'import' && before?.text !== '.' && before?.text !== '?.';
    if (b.text === '[') return isA ? !/^[)\]}]$/u.test(a.text) : a.kind === 'word' && SPACED.test(a.text);
    if (b.text === ':') return asked > 0;
    if (/^(?:\+\+|--)$/u.test(b.text) && !isSign(b, a)) return false;
    return true;
  }
  if (isA) return isClose(a) || /^[,;:{]$/u.test(a.text) || BETWEEN.test(a.text) || /^(?:[-+]|\+\+|--)$/u.test(a.text) || holds === 'for';
  return !(a.kind === 'text' && b.kind === 'word' && a.text.startsWith('/'));
}

/** What a block's closing bracket can be followed by without its statement being over. */
const goesOn = (t: Token | undefined) => t !== undefined && (t.kind === 'mark' ? /^(?:[)\],;.(]|\?\.|[?:]|&&|\|\||\?\?|[=!]==?)$/u.test(t.text) : t.kind === 'word' && /^(?:else|catch|finally|while|from|instanceof|in|of)$/u.test(t.text));
/** Whether a statement or a value can begin with it. */
const canBegin = (t: Token) => t.kind !== 'mark' || /^(?:[([{!~+\-;}]|\+\+|--|\.\.\.)$/u.test(t.text);
/** How many brackets around the place are shown with it: of `send("save")`, more than the text. */
const OUT = 2;

/** Whether the bracket at `i` closes a block, and so a statement. Of one that was opened further up, a `=` after it says that it's what `let { a } = b` takes out of `b`. */
function closesBlock(all: readonly Token[], i: number): boolean {
  for (let k = i, depth = 0; k >= 0; k--) {
    if (isClose(all[k]!)) depth++;
    else if (isOpen(all[k]!) && --depth === 0) return blockAfter(all[k - 1]) || endsCase(all, k - 1);
  }
  return all[i + 1]?.text !== '=';
}

/**
 * Where the statement or the member that the place is in begins, among the tokens before it. `isInside`: what it hangs
 * on isn't shown with it, such as the `if` in front of `if (a) b(), c()`.
 */
function startOf(all: readonly Token[], place: number): { at: number; isInside: boolean } {
  let [depth, out, comma, after] = [0, 0, -1, 0];
  const from = (i: number): ReturnType<typeof startOf> => (comma < 0 ? { at: i, isInside: false } : { at: comma, isInside: all[i]!.kind === 'word' && HOLDS_A_LIST.test(all[i]!.text) && !/^(?:let|const|var)$/u.test(all[i]!.text) });
  for (let i = place - 1; i >= 0; i--) {
    const t = all[i]!;
    if (isClose(t)) {
      if (depth === 0 && t.text === '}' && !goesOn(all[i + 1]) && closesBlock(all, i)) return from(i + 1);
      if (depth++ === 0) after = i + 1;
    }
    else if (isOpen(t)) {
      if (depth > 0) depth--;
      else if (t.text === '{') return from(i + 1);
      else if (++out > OUT) return { at: comma < 0 ? i + 1 : comma, isInside: true };
      // The commas so far were between this bracket's values, not between statements.
      else comma = -1;
    } else if (depth === 0 && t.kind === 'mark') {
      if (t.text === ';') return from(i + 1);
      if (t.text === ',' && comma < 0) comma = i + 1;
    }
  }
  // A bracket that was opened before the piece begins can only be left out.
  return comma >= 0 ? from(0) : { at: depth > 0 ? after : 0, isInside: false };
}
/** Where it ends: after its semicolon, or before the bracket that closes what it's in. */
function endOf(all: readonly Token[], start: number, to: number): number {
  for (let i = start, depth = 0; i < all.length; i++) {
    const t = all[i]!;
    if (isOpen(t)) depth++;
    else if (isClose(t)) { if (depth === 0) return i; if (--depth === 0 && t.text === '}' && t.at >= to - 1 && !goesOn(all[i + 1])) return i + 1; }
    // A place may have its semicolon in it already.
    else if (depth === 0 && t.kind === 'mark' && ((t.text === ';' && t.at >= to - 1) || (t.text === ',' && t.at >= to))) return t.text === ';' ? i + 1 : i;
  }
  return all.length;
}

/** Words that another word or a text can follow, and words that can follow one. */
const LEADS = /^(?:return|typeof|case|in|of|delete|void|throw|new|await|yield|else|do|break|continue|for|instanceof|async|function|const|let|var|using|class|extends|static|get|set|accessor|import|export|default|from|as)$/u;
const FOLLOWS = /^(?:in|of|instanceof|as|from|extends)$/u;
/** A sentence or a page's source in the middle of a text can look like code from some bracket on. Two words in a row give it away. */
function isCode(all: readonly Token[], code: string): boolean {
  return all.every((t, i) => {
    if (t.kind === 'word' && /\\(?!u)/u.test(t.text)) return false;
    // `https://notes.app`, and no comment.
    if (t.kind === 'comment' && t.text.startsWith('//') && code[t.at - 1] === ':' && /^(?:https?|wss?|ftp|file)$/iu.test(all[i - 2]?.text ?? '')) return false;
    const next = all[i + 1];
    if (t.text === '.' && next && next.kind !== 'word') return false;
    if (!next || t.kind === 'mark' || t.kind === 'comment' || next.kind === 'mark' || next.kind === 'comment') return true;
    if ((t.kind === 'word' && LEADS.test(t.text)) || (next.kind === 'word' && FOLLOWS.test(next.text)) || (t.kind === 'word' && next.text.startsWith('`'))) return true;
    // Without a semicolon, a new line ends a statement too.
    return code.slice(t.at + t.text.length, next.at).includes('\n');
  });
}

const INDENT = '  ';
/** How far back a statement's beginning is looked for, and how much of it is laid out. A map can hold anything. */
const MOST = { back: 400, on: 6_000 };

/** A line of a whole file, and what it's known by in another build of the same code. */
export interface Laid { text: string; key: string }
export function unfoldAll(code: string): Laid[] {
  if (!code.trim()) return [];
  return layout([...tokens(code, 0)], [0, 0]).flatMap(({ indent, pieces }) => {
    // A comment, or a text between backticks, may have lines of its own.
    const keys = pieces.map((p) => p.key).join('').split('\n');
    return pieces.map((p) => p.text).join('').split('\n').map((text, i) => ({ text: i ? text.trimEnd() : INDENT.repeat(Math.min(indent, 20)) + text.trimEnd(), key: keys[i]!.trimEnd() }));
  });
}

/**
 * The statement around a place, laid out. `isStart` and `isEnd`: the piece begins or ends where the file does. Null when
 * the piece can't be read from any point before the place, so that it's better shown as it is.
 */
export function unfold(piece: string, [first, last]: readonly [from: number, to: number], { isStart = false, isEnd = false } = {}): { lines: Unfolded[]; first: number } | null {
  const skipped = Math.max(0, first - MOST.back);
  const code = piece.slice(skipped, first + MOST.on);
  if (skipped) isStart = false;
  if (piece.length > first + MOST.on) isEnd = false;
  const place = [first - skipped, Math.min(code.length, last - skipped)] as const;
  const [from, to] = place;
  // The piece can begin inside a text. From somewhere on, its words fall where the place begins.
  const begins = [...(isStart || from === 0 ? [0] : []), ...[...code.slice(0, from).matchAll(/[;{}(,]/gu)].map((m) => m.index + 1), from];
  for (const begin of begins) {
    const all: Token[] = [];
    let at = -1;
    for (const t of tokens(code, begin)) {
      if (t.at === from) at = all.length;
      else if (at === -1 && t.at > from) break;
      all.push(t);
    }
    if (at === -1) continue;
    const { at: start, isInside } = startOf(all, at);
    const end = endOf(all, start, to);
    const shown = all.slice(start, end);
    if (!shown.length || !isCode(shown, code)) return null;
    const lines = layout(shown, place).map(({ indent, pieces }): Unfolded => {
      const hits = pieces.flatMap((p, i) => (p.isHit ? [i] : []));
      const [a, b] = [hits[0] ?? -1, hits.at(-1) ?? -1];
      const text = (some: typeof pieces) => some.map((p) => p.text).join('');
      return a === -1 ? { before: INDENT.repeat(indent) + text(pieces), hit: '', after: '' } : { before: INDENT.repeat(indent) + text(pieces.slice(0, a)), hit: text(pieces.slice(a, b + 1)), after: text(pieces.slice(b + 1)) };
    });
    // A place that begins with a closing bracket belongs to something further up.
    if (!lines.some((l) => l.hit)) return null;
    // Said where something is left out in the middle of what belongs together.
    const isWhole = isInside || !canBegin(shown[0]!) ? false : start > 0 ? !goesOn(all[start]) : begin === 0 ? isStart : /[;{}(,]/u.test(code[begin - 1]!);
    if (!isWhole) lines[0]!.before = `…${lines[0]!.before}`;
    if (end === all.length && !isEnd) lines.at(-1)!.after += '…';
    return { lines, first: Math.max(0, lines.findIndex((l) => l.hit)) };
  }
  return null;
}
