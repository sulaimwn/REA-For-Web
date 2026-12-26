// Questions the map can answer by itself: instantly, always with evidence, and without spending anyone's
// allowance. Anything it can't answer exactly goes to the model.
import { isUnlikelyEndpoint, knownPurpose, nodesOf, plainText, PURPOSES, whereOf, type Anatomy, type Part, type Path, type Sentence } from '@rea-studio/anatomy';
import type { Evidence, StudioNode } from '@rea-studio/schema';
import { cleanLabel } from './brief.js';
import type { AppIndex } from './tools.js';

const link = (text: string, id: string) => `[${cleanLabel(text)}](node:${id})`;
const partLink = (p: Part) => link(p.name, p.id);
const written = (s: Sentence) => s.map((p) => (typeof p === 'string' ? p : p.ids[0] ? link(p.text, p.ids[0]) : p.text)).join('');
const exact = (e: readonly Evidence[] | Evidence) => {
  const at = whereOf(e);
  return at && /:\d+$/u.test(at) ? at : null;
};
const FROM_CODE = 'This comes from reading the code. The app wasn’t run.';
const partly = (app: AppIndex) => (app.ix.project.analysis.coverage.status === 'complete' ? '' : ' REA could only read part of this app, so there may be more.');

function overview(app: AppIndex): string | null {
  const [first, second, ...rest] = app.anatomy.summary;
  if (!first) return null;
  return [`${written(first)}${second ? ` ${written(second)}` : ''}`, rest.map((s) => `- ${written(s)}`).join('\n'), `${FROM_CODE}${partly(app)}`].filter(Boolean).join('\n\n');
}

function followed(app: AppIndex, path: Path): string {
  const steps = path.steps.map((s, i) => `${i + 1}. ${written(s.text)}${s.where ? ` (\`${s.where}\`)` : ''}.`);
  const guess = path.steps.some((s) => s.certainty === 'heuristic') ? ' One or more steps match by name only, so check them.' : '';
  return `${steps.join('\n')}\n\n${FROM_CODE}${guess}${partly(app)}`;
}

/** Parts of a kind, each with the parts that use it. */
function usedBy(app: AppIndex, nodes: StudioNode[], words: (n: StudioNode) => string): string[] {
  return nodes.map((n) => {
    const part = app.parts.partOf.get(n.id)!;
    const users = (app.parts.incoming.get(part.id) ?? []).filter((l) => l.verb !== 'contains' && l.verb !== 'has');
    const from = users.slice(0, 4).map((l) => {
      const at = exact(l.edges.map((e) => e.evidence));
      return `${partLink(app.parts.partOf.get(l.from)!)}${at ? ` at \`${at}\`` : ''}`;
    });
    return `- ${link(words(n), n.id)}${from.length ? `, in ${from.join(' and ')}${users.length > 4 ? ` and ${users.length - 4} more` : ''}` : ''}`;
  });
}

function capped(lines: string[], max = 10): string {
  return [...lines.slice(0, max), ...(lines.length > max ? [`- and ${lines.length - max} more`] : [])].join('\n');
}

function servers(app: AppIndex): string | null {
  const found = nodesOf(app.ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e));
  if (!found.length) return null;
  return `The code names ${found.length === 1 ? 'one likely address' : `${found.length} likely addresses`}:\n\n${capped(usedBy(app, found, (n) => (n.kind === 'endpoint' ? n.value : '')))}\n\nNaming an address doesn’t prove the app contacts it, and addresses put together while the app runs wouldn’t show up here.${partly(app)}`;
}

function stored(app: AppIndex): string | null {
  const found = nodesOf(app.ix, 'storage');
  const named = found.filter((s) => s.name !== null);
  if (!named.length) return null;
  const unread = found.length - named.length;
  return `${capped(usedBy(app, named, (n) => (n.kind === 'storage' ? n.name! : '')), 12)}\n\n${unread ? 'It also stores values whose names are only set while it runs. ' : ''}${FROM_CODE}${partly(app)}`;
}

function windows(app: AppIndex): string | null {
  const found = nodesOf(app.ix, 'window');
  if (!found.length) return null;
  const lines = found.map((w) => {
    const settings = w.webPreferences.filter((p) => typeof p.value === 'boolean').map((p) => `\`${p.name}\` ${p.value ? 'on' : 'off'}`);
    const at = exact(w.evidence);
    return `- ${link('A window', w.id)}${at ? ` opened at \`${at}\`` : ''}${w.preloadPath ? `, with the preload script \`${w.preloadPath}\`` : ''}${settings.length ? `. It sets ${settings.join(', ')}` : '. REA found no settings that differ from Electron’s defaults'}.`;
  });
  const checks = app.anatomy.checks.filter((c) => c.ids.some((id) => found.some((w) => w.id === id))).map((c) => written(c.text));
  return `${lines.join('\n')}${checks.length ? `\n\n${checks.join('\n\n')}` : ''}\n\n${FROM_CODE}`;
}

function reaching(app: AppIndex, wanted: string[]): string | null {
  const lines: string[] = [];
  const names = new Map(app.anatomy.lanes.flatMap((l) => l.cards.flatMap((c) => [[c.id, { label: c.title, ids: c.ids }] as const, ...c.rows.map((r) => [r.id, { label: r.label, ids: r.ids }] as const)])));
  for (const id of wanted) {
    const purpose = PURPOSES.find((p) => p.id === id)!;
    const card = app.anatomy.lanes.flatMap((l) => l.cards).find((c) => c.id === `purpose:${id}`);
    if (!card) continue;
    const rows = new Set([card.id, ...card.rows.map((r) => r.id)]);
    const users = [...new Set(app.anatomy.wires.filter((w) => rows.has(w.to)).map((w) => w.from))].map((from) => names.get(from)).filter((n) => n?.ids[0]);
    const uses = card.rows.slice(0, 5).map((r) => link(r.label, r.ids[0]!)).join(', ');
    lines.push(`- **${purpose.title}:** ${users.length ? `${users.slice(0, 6).map((u) => link(u!.label, u!.ids[0]!)).join(', ')} ${users.length === 1 ? 'calls' : 'call'} ${uses}` : `it can call ${uses}`}${card.rows.length > 5 ? ` and ${card.rows.length - 5} more` : ''}.`);
  }
  if (!lines.length) return `REA found no functions for ${wanted.map((id) => PURPOSES.find((p) => p.id === id)!.noun).join(' or ')} in this program. That isn’t proof: a program can look functions up by name while it runs.`;
  return `${lines.join('\n')}\n\nThis is judged by the names of the functions it borrows. ${FROM_CODE}`;
}

const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** An exact answer from the map, as Markdown with links to parts, or null. */
export function directAnswer(app: AppIndex, question: string): string | null {
  const q = question.trim();
  if (same(q, 'How is this app put together?')) return overview(app);
  const path = app.anatomy.paths.find((p) => same(q, `What happens when the page calls ${p.title}?`) || same(q, `What does ${p.title} do?`));
  if (path) return followed(app, path);
  if (same(q, 'Which servers does it mention, and from which code?')) return servers(app);
  if (same(q, 'What does it store, and which code writes it?')) return stored(app);
  if (same(q, 'How are its windows set up?')) return windows(app);
  if (same(q, 'What does it do with files and the network?')) return reaching(app, ['files', 'network']);
  if (same(q, 'Which of its methods touch files or the network?')) return reaching(app, ['files', 'network']);
  const addon = nodesOf(app.ix, 'native-addon').find((n) => same(q, `What is ${app.parts.partOf.get(n.id)!.name} likely to be for?`));
  if (addon) {
    const name = app.parts.partOf.get(addon.id)!.name;
    const purpose = knownPurpose(name);
    if (purpose) return `${link(name, addon.id)} is probably for ${purpose}, judging by its name. It’s a native add-on: compiled code that the app’s JavaScript loads. REA doesn’t look inside those.`;
  }
  return messageAnswer(app, q);
}

/**
 * "Which file handles notes:save?" A question that only asks where a named message is sent or answered, when the
 * map has exactly one answer. Questions about what the code does with it still go to the model.
 */
function messageAnswer(app: AppIndex, question: string): string | null {
  const { ix, anatomy } = app;
  if (ix.project.target.appKind !== 'electron') return null;
  const lookup = /\b(?:which|what)\s+(?:(?:ipc|source|main|process|main-process)\s+)*(?:channel|message|file|handler)\b/iu;
  const registration = /\b(?:where (?:is|does)|who (?:handles|answers)|locate|find|identify|trace)\b.*\b(?:ipc|channel|message|handle[ds]?|handler|answer(?:s|ed)?|received|registered)\b/iu;
  if ((!lookup.test(question) && !registration.test(question)) || /\b(?:compare|contrast|versus|vs|why|how|explain|behavior|payload|writes?|returns?|stores?)\b/iu.test(question)) return null;
  const said = new Set(question.match(/[\w$]+(?:[.:\-/][\w$]+)*/gu) ?? []);
  const named = nodesOf(ix, 'ipc-channel').filter((c) => c.resolution === 'literal' && c.channel !== null && said.has(c.channel) && /[:./-]/u.test(c.channel));
  const viaMember = anatomy.paths.filter((p) => {
    const member = p.title.replace(/\(\)$/u, '');
    return said.has(member) || said.has(`window.${member}`);
  });
  const paths = named.length ? anatomy.paths.filter((p) => p.steps.some((s) => s.ids.some((id) => named.some((c) => c.id === id)))) : viaMember;
  const answered = paths.filter((p) => p.steps.some((s) => / answers /u.test(plainText(s.text))));
  if (named.length > 1 || answered.length !== 1) return null;
  return followed(app, answered[0]!);
}

export type { Anatomy };
