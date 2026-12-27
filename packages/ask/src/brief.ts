// The app as text for a model: the same summary, paths and parts the page shows, with links ready to copy.
// One source for both, so an answer can't disagree with the summary beside it.
import { codeText, type Anatomy, type Card, type FindCode, type IdCodec, type Path, type Phrase, type Sentence } from '@rea-studio/anatomy';
import { readId, writeId } from './answer.js';

/** Short stand-ins (n1, n2) for node ids, one table per conversation: 64-digit ids get miscopied and cost most of the budget (T079). */
export class ShortIds implements IdCodec {
  private readonly toShort = new Map<string, string>();
  private readonly toFull = new Map<string, string>();
  /**
   * `has`: whether a real id exists. `find`: the one part with exactly this name, for links whose id a model got wrong
   * while copying the right name (T079).
   */
  constructor(private readonly has: (id: string) => boolean, private readonly find: (name: string) => string | null = () => null) {}
  short(id: string): string {
    let s = this.toShort.get(id);
    if (!s) {
      s = `n${this.toShort.size + 1}`;
      this.toShort.set(id, s);
      this.toFull.set(s, id);
    }
    return s;
  }
  full(text: string | null | undefined): string | null {
    if (!text) return null;
    const bare = text.trim().replace(/^node:/u, '');
    return this.toFull.get(bare) ?? [bare, readId(bare)].find((id) => this.has(id)) ?? null;
  }
  /** For the model: an earlier answer's real ids as short ones. */
  shorten(answer: string): string {
    return answer.replace(/\]\(node:([^)\n]+)\)/gu, (_, id: string) => `](node:${this.short(readId(id))})`);
  }
  /** For the page: a new answer's short ids as real ones. A made-up id with no matching name stays, and shows as not found. */
  restore(answer: string): string {
    return answer
      .replace(/\[([^\]\n]{1,200})\]\(node:\s*([^)\s]+)\s*\)/gu, (whole, label: string, id: string) => {
        const real = this.full(id) ?? this.find(label.replaceAll('`', '').trim());
        return real ? `[${label}](node:${writeId(real)})` : whole;
      })
      .replace(/\bnode:\s*(n\d+)\b/gu, (whole, id: string) => {
        const real = this.toFull.get(id);
        if (real === undefined) return whole;
        const written = writeId(real);
        // `node:app` alone would read as one of Node's own modules.
        return /[:_]/u.test(written) || written.length > 20 ? `node:${written}` : `[${cleanLabel(real)}](node:${written})`;
      });
  }
}

/** App text can hold brackets or line breaks. Inside a link's label they'd break the link or start a new line. */
export const cleanLabel = (s: string, max = 90) => s.replace(/[[\]`*<>|]|\s+/gu, ' ').trim().slice(0, max) || 'unnamed';

/** One form for `save`, `saves`, `saved` and `saving`, to compare words by. Not for showing. */
export function stem(word: string): string {
  const one = word.replace(/(?<=[^s])s$/u, '');
  return one.length > 3 ? one.replace(/(?:ing|ied|ed|ie|e|y)$/u, '') : one;
}
const words = (s: string) => s.replace(/([a-z0-9])([A-Z])/gu, '$1 $2').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2).map(stem);

const ABOUT_ACCESS = /\b(?:access|permissions?|reach|touch|privacy|private|safe|secure|send|sent|upload|internet|online|servers?|track|spy|collect|passwords?|camera|microphone|location|files?|store|network)\b/iu;
const ABOUT_ACTION = /\b(?:what happens|happen when|when i|when you|how does it|how do(?:es)? (?:the|this)|step by step|trace|click|press|save|open)\b/iu;

export interface AboutApp {
  title: string;
  version: string | null;
  what: string;
  /** What the analysis had to leave out, in a sentence; null when it read everything it knows how to read. */
  partly: string | null;
  code?: FindCode;
}

export const APP_WORDS: Record<Anatomy['appKind'], string> = {
  electron: 'a desktop app', javascript: 'a JavaScript app', dotnet: 'a .NET program',
  native: 'a native program, compiled to machine code', android: 'an Android app', web: 'a website', extension: 'an extension for web browsers', 'editor-extension': 'an extension for VS Code, which runs with all rights of whoever installed it', 'npm-package': 'a package for npm, which runs with all rights of whoever uses it',
};

/**
 * `question` puts the most useful section first, because small models lean on what they read first. Leave it out for
 * Claude, so every question about an app starts with the same text and reads it from cache.
 */
export function askBrief(a: Anatomy, app: AboutApp, ids: Pick<IdCodec, 'short'>, question = '', max = 5_600): string {
  const phrase = (p: Phrase) => (typeof p === 'string' ? p : p.ids[0] ? `[${cleanLabel(p.text)}](node:${ids.short(p.ids[0])})` : p.text);
  const text = (s: Sentence) => s.map(phrase).join('');
  const plain = (s: Sentence) => s.map((p) => (typeof p === 'string' ? p : p.text)).join('');
  const link = (label: string, id: string | undefined) => (id ? `[${cleanLabel(label)}](node:${ids.short(id)})` : cleanLabel(label));
  const asked = new Set(words(question));
  const hits = (s: string) => words(s).filter((w) => asked.has(w)).length;

  const code = (s: Path['steps'][number]) => {
    const found = app.code?.(s.range, { lines: 2 });
    return found ? `, code: ${codeText(found).replace(/\s+/gu, ' ').replaceAll('`', '’').replaceAll('](', '] (').trim().slice(0, 160)}` : '';
  };
  /** With its code for the paths a question is about; the others can be looked up. */
  const route = (p: Path, withCode: boolean) => `- ${cleanLabel(p.title)}: ${p.steps.map((s) => {
    const step = text(s.text);
    const where = `${s.where && !step.includes(s.where) ? cleanLabel(s.where, 200) : ''}${withCode ? code(s) : ''}`.replace(/^, /u, '');
    return `${step}${where ? ` (${where})` : ''}${s.certainty === 'heuristic' ? ' [this site’s guess]' : ''}`;
  }).join(' → ')}`;
  const paths = a.paths
    .map((p, i) => ({ p, i, score: hits(`${p.title} ${p.steps.map((s) => plain(s.text)).join(' ')}`) }))
    .sort((x, y) => y.score - x.score || x.i - y.i).map((x, i) => route(x.p, question !== '' && i < 2));
  const card = (c: Card) => {
    const rows = c.rows.slice(0, 8).map((r) => `${link(r.label, r.ids[0])}${r.detail ? ` ${cleanLabel(r.detail)}` : ''}`).join(', ');
    return `${link(c.title, c.ids[0])}${c.note ? ` (${cleanLabel(c.note)})` : ''}${rows ? `: ${rows}` : ''}${c.rows.length > 8 ? ` and ${c.rows.length - 8} more` : ''}`;
  };
  // Folded cards hold what most apps have. They're named with a count, except permissions: people ask about each.
  const folded = (c: Card) => (c.rows.length && c.id.startsWith('asks:') ? `${cleanLabel(c.title)}: ${c.rows.map((r) => link(r.label, r.ids[0])).join(', ')}` : `${cleanLabel(c.title)}${c.rows.length ? ` (${c.rows.length})` : ''}`);
  const lanes = a.lanes.map((l) => {
    const cards = l.cards.filter((c) => !c.quiet);
    const rest = l.cards.filter((c) => c.quiet);
    if (!l.cards.length) return `- ${l.title}: ${l.empty}.`;
    return `- ${l.title}, ${l.hint.toLowerCase()}: ${[...cards.slice(0, 6).map(card), ...rest.slice(0, 4).map(folded)].join('; ')}`;
  });
  const sections = {
    summary: ['SUMMARY', ...a.summary.map((s) => `- ${text(s)}`)],
    paths: [question ? 'PATHS THROUGH THE APP, closest to the question first' : 'PATHS THROUGH THE APP', ...paths.slice(0, question ? 8 : 40)],
    parts: ['PARTS, in reading order', ...lanes],
    checks: ['WORTH KNOWING', ...a.checks.map((c) => `- ${c.title}. ${text(c.text)}`)],
    installing: ['WHAT ITS INSTALLER DOES, by the installer’s own instructions', ...a.installing.map((d) => `- ${d.title}. ${cleanLabel(plain(d.text), 400)}`)],
  };
  const order: (keyof typeof sections)[] = !question ? ['summary', 'paths', 'parts', 'checks', 'installing']
    : ABOUT_ACTION.test(question) ? ['paths', 'summary', 'parts', 'checks', 'installing']
      : ABOUT_ACCESS.test(question) ? ['summary', 'checks', 'installing', 'parts', 'paths'] : ['summary', 'parts', 'paths', 'checks', 'installing'];
  let out = `${cleanLabel(app.title)}${app.version ? ` ${cleanLabel(app.version, 30)}` : ''} is ${app.what}. Everything below comes from the analysis. Links are ready to copy.${app.partly ? ` ${app.partly}` : ''}`;
  for (const key of order) {
    const [title, ...lines] = sections[key] as [string, ...string[]];
    if (!lines.length || out.length + title.length + lines[0]!.length + 4 > max) continue;
    out += `\n\n${title}`;
    for (const line of lines) {
      if (out.length + line.length + 1 > max) break;
      out += `\n${line}`;
    }
  }
  return out;
}
