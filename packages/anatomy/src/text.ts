// An app's own names are untrusted text. Some characters in them change how a line reads without being seen, and a
// name can be a million letters long.
import type { Evidence, Origin, StudioEdge, StudioNode, StudioProject } from '@rea-studio/schema';

/**
 * Characters nobody can see: ones that turn the reading direction around, ones without any width, and control
 * characters. A zero-width joiner inside an emoji is part of its picture, and stays.
 */
const UNSEEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u200C\u200E\u200F\u2028-\u202E\u2060-\u206F\u3164\uFE00-\uFE0D\uFEFF\uFFA0\uFFF0-\uFFFB\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]|(?<!\p{Extended_Pictographic}\uFE0F?)\u200D/gu;
/** Shows them as what they are: \`pay[U+202E]gpj.exe\`. */
export const visible = (text: string): string => text.replace(UNSEEN, (c) => `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`);

/** Real names and paths are far shorter. Longer ones would freeze a page that has to lay them out. */
const LONGEST = 300;
const oneLine = (text: string) => (/[\t\n\r]/u.test(text) ? text.replace(/\s*[\t\n\r]\s*/gu, ' ') : text);
export const readableName = (text: string): string => {
  const short = text.length > LONGEST ? `${text.slice(0, LONGEST).replace(/[\uD800-\uDBFF]$/u, '')}…` : text;
  return visible(oneLine(short));
};

/** REA's sentences about an app, which can quote it. */
const readableNote = (text: string): string => (text.length <= 2_000 && isAscii(text) ? text : visible(text.length > 2_000 ? `${text.slice(0, 2_000)}…` : text));

const isAscii = (text: string) => !/[^\x20-\x7E]/u.test(text);
const clean = (text: string): string => (text.length <= LONGEST && isAscii(text) ? text : readableName(text));

/** Any value with every text in it readable. The same value when nothing had to change, which is nearly always. */
function cleanAll<T>(value: T, skip?: ReadonlySet<string>): T {
  if (typeof value === 'string') return clean(value) as T;
  if (Array.isArray(value)) {
    const next = value.map((x: unknown) => cleanAll(x));
    return next.some((x, i) => x !== value[i]) ? (next as T) : value;
  }
  if (value === null || typeof value !== 'object') return value;
  let changed: Record<string, unknown> | null = null;
  for (const k in value) {
    const v: unknown = value[k];
    if (skip?.has(k) || (typeof v !== 'string' && typeof v !== 'object')) continue;
    const next = cleanAll(v);
    if (next !== v) (changed ??= {})[k] = next;
  }
  return changed ? { ...value, ...changed } : value;
}

function cleanEvidence(e: Evidence): Evidence {
  const location = e.location && cleanAll(e.location);
  const extractor = clean(e.extractor);
  const limitations = each(e.limitations, readableNote);
  return location === e.location && extractor === e.extractor && limitations === e.limitations ? e : { ...e, extractor, limitations, location };
}
function cleanOrigin(o: Origin): Origin {
  if (o.source === 'rea') return o;
  const basis = readableNote(o.basis ?? '');
  return basis === o.basis ? o : { ...o, basis };
}

/** Ids join things up and are never shown. The rest have rules of their own. */
const APART: ReadonlySet<string> = new Set(['id', 'kind', 'evidence', 'origin']);
function cleanNode(n: StudioNode): StudioNode {
  const shown = cleanAll(n, APART);
  const evidence = each(n.evidence, cleanEvidence);
  const origin = cleanOrigin(n.origin);
  return shown === n && evidence === n.evidence && origin === n.origin ? n : { ...shown, evidence, origin };
}
function cleanEdge(e: StudioEdge): StudioEdge {
  const evidence = cleanEvidence(e.evidence);
  const details = cleanAll(e.details);
  const origin = cleanOrigin(e.origin);
  return evidence === e.evidence && details === e.details && origin === e.origin ? e : { ...e, evidence, details, origin };
}
function each<T>(list: T[], change: (x: T) => T): T[] {
  let next: T[] | null = null;
  for (let i = 0; i < list.length; i++) {
    const x = change(list[i]!);
    if (x !== list[i]) (next ??= [...list])[i] = x;
  }
  return next ?? list;
}

/**
 * A project whose names can be shown: one line each, not endless, and with nothing hidden in them. Everything that shows
 * an app goes through `indexProject`, which starts with this. Code is left as it is, because places in it are counted
 * in characters; `codeIn` shows what's hidden there.
 */
export function readableProject(p: StudioProject): StudioProject {
  const nodes = each(p.nodes, cleanNode);
  const edges = each(p.edges, cleanEdge);
  const target = cleanAll(p.target);
  const editor = cleanAll(p.editor);
  const npm = cleanAll(p.npm);
  const limitations = each(p.analysis.limitations, readableNote);
  const findings = each(p.findings, (f) => { const notes = each(f.notes, readableNote); return notes === f.notes ? f : { ...f, notes }; });
  return nodes === p.nodes && edges === p.edges && target === p.target && editor === p.editor && npm === p.npm && limitations === p.analysis.limitations && findings === p.findings ? p : { ...p, ...(editor ? { editor } : {}), ...(npm ? { npm } : {}), nodes, edges, target, findings, analysis: { ...p.analysis, limitations } };
}
