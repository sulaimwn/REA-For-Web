// Questions the map can answer by itself: instantly, always with evidence, and without spending anyone's
// allowance. Anything it can't answer exactly goes to the model.
import { capital, importPurposes, isUnlikelyEndpoint, knownPurpose, memberPurpose, nodesOf, permissionMeaning, plainText, PURPOSES, upTo, whereOf, type Anatomy, type MemberPurpose, type Part, type Path, type Purpose, type Sentence } from '@rea-studio/anatomy';
import type { Evidence, StudioNode } from '@rea-studio/schema';
import { cleanLabel } from './brief.js';
import type { AppIndex } from './tools.js';

// Answers are Markdown, and an app's own text must not be able to write any: every piece of it goes through one of these.
const link = (text: string, id: string) => `[${cleanLabel(text)}](node:${id})`;
const code = (text: string) => `\`${text.replaceAll('`', '’').replace(/\s+/gu, ' ').trim().slice(0, 160)}\``;
const words = (text: string) => text.replace(/[\\`*_[\]<>|~]/gu, '\\$&').replace(/\s+/gu, ' ');
const partLink = (p: Part) => link(p.name, p.id);
const written = (s: Sentence) => s.map((p) => (typeof p === 'string' ? words(p) : p.ids[0] ? link(p.text, p.ids[0]) : words(p.text))).join('');
const all = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const exact = (e: readonly Evidence[] | Evidence) => {
  const at = whereOf(e);
  return at && /:\d+$/u.test(at) ? at : null;
};
const FROM_CODE = 'This comes from reading the code. The app wasn’t run.';
const partly = (app: AppIndex) => (app.ix.project.analysis.coverage.status === 'complete' ? '' : ` ${capital(app.ix.reader)} could only read part of this app, so there may be more.`);

function overview(app: AppIndex): string | null {
  const [first, second, ...rest] = app.anatomy.summary;
  if (!first) return null;
  return [`${written(first)}${second ? ` ${written(second)}` : ''}`, rest.map((s) => `- ${written(s)}`).join('\n'), `${FROM_CODE}${partly(app)}`].filter(Boolean).join('\n\n');
}

function followed(app: AppIndex, path: Path): string {
  const steps = path.steps.map((s, i) => `${i + 1}. ${written(s.text)}${s.where ? ` (${code(s.where)})` : ''}.`);
  const guess = path.steps.some((s) => s.certainty === 'heuristic') ? ' One or more steps are this site’s guess, so check them.' : '';
  return [steps.join('\n'), callsOf(app, path), `${FROM_CODE}${guess}${partly(app)}`].filter(Boolean).join('\n\n');
}

/** How much more a function does than its path tells, which is only what stands out. */
function callsOf(app: AppIndex, path: Path): string | null {
  const fn = app.ix.byId.get(path.id);
  if (fn?.kind !== 'native-function') return null;
  const targets = [...new Set((app.ix.outgoing.get(fn.id) ?? []).filter((e) => e.relation === 'calls').map((e) => e.target))].map((id) => app.ix.byId.get(id)?.kind);
  const own = targets.filter((k) => k === 'native-function').length;
  const borrowed = targets.filter((k) => k === 'native-import').length;
  if (own + borrowed <= path.steps.length) return null;
  return `In all it calls ${own.toLocaleString('en-US')} of the program’s own functions and ${borrowed.toLocaleString('en-US')} borrowed ones. Most of those say little about what it’s for.`;
}

/** Things of one kind, each with what the code does with it and where. */
function usedBy(app: AppIndex, nodes: StudioNode[], name: (n: StudioNode) => string): string[] {
  return nodes.map((n) => {
    const part = app.parts.partOf.get(n.id)!;
    const by = new Map<string, Map<string, string[]>>();
    for (const l of app.parts.incoming.get(part.id) ?? []) {
      if (l.verb === 'contains' || l.verb === 'has') continue;
      const users = by.get(l.passive) ?? new Map<string, string[]>();
      const at = exact(l.edges.map((e) => e.evidence));
      const user = partLink(app.parts.partOf.get(l.from)!);
      users.set(user, [...new Set([...(users.get(user) ?? []), ...(at ? [at] : [])])]);
      by.set(l.passive, users);
    }
    const said = [...by].map(([passive, users]) => {
      const list = [...users].map(([user, places]) => `${user}${places.length ? ` at ${all(places.slice(0, 3).map(code))}` : ''}`);
      return `${passive} ${all([...list.slice(0, 3), ...(list.length > 3 ? [`${list.length - 3} more`] : [])])}`;
    });
    return `- ${link(name(n), n.id)}${said.length ? `: ${said.join('; ')}` : ''}`;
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
  // Only JavaScript's calls tell reading from writing. For the rest, the map knows where a name is used and no more.
  const verbs = (n: StudioNode) => (app.parts.incoming.get(app.parts.partOf.get(n.id)!.id) ?? []).map((l) => l.verb);
  const onlyRead = named.filter((n) => verbs(n).includes('reads') && !verbs(n).includes('writes'));
  const writer = onlyRead.length ? `${capital(app.ix.reader)} found no code that writes ${onlyRead.length === named.length ? (named.length === 1 ? 'it' : 'any of them') : all(onlyRead.slice(0, 5).map((n) => link(n.name!, n.id)).concat(onlyRead.length > 5 ? [`${onlyRead.length - 5} more`] : []))}. ` : '';
  return `${capped(usedBy(app, named, (n) => (n.kind === 'storage' ? n.name! : '')), 12)}\n\n${writer}${unread ? `It also stores values whose names ${app.ix.reader} couldn’t read. ` : ''}${FROM_CODE}${partly(app)}`;
}

function windows(app: AppIndex): string | null {
  const found = nodesOf(app.ix, 'window');
  if (!found.length) return null;
  const lines = found.map((w) => {
    const settings = w.webPreferences.filter((p) => p.name !== 'preload').map((p) => (typeof p.value === 'boolean' ? `${code(p.name)} ${p.value ? 'on' : 'off'}` : p.value !== null ? `${code(p.name)} to ${code(String(p.value))}` : null)).filter((x) => x !== null);
    const open = w.webPreferences.filter((p) => p.name !== 'preload' && p.value === null).map((p) => `${code(p.name)}${p.expression ? ` depends on ${code(p.expression)}` : ' couldn’t be read'}`);
    const at = exact(w.evidence);
    // What a missing setting means depends on Electron's version, and on code REA may not have been able to follow.
    const said = [settings.length ? `It sets ${all(settings)}` : '', open.length ? all(open) : ''].filter(Boolean).join('. ') || `${capital(app.ix.reader)} couldn’t read any settings for it`;
    return `- ${link('A window', w.id)}${at ? ` opened at ${code(at)}` : ''}${w.preloadPath ? `, with the preload script ${code(w.preloadPath)}` : ''}. ${said}.`;
  });
  const checks = app.anatomy.checks.filter((c) => c.ids.some((id) => found.some((w) => w.id === id))).map((c) => written(c.text));
  return `${lines.join('\n')}${checks.length ? `\n\n${checks.join('\n\n')}` : ''}\n\n${FROM_CODE}`;
}

/** Which of the program's own functions use files, the network and so on: read from each one's own calls. */
function reaching(app: AppIndex, wanted: Purpose[]): string | null {
  const { ix, parts, anatomy } = app;
  const dotnet = ix.project.target.appKind === 'dotnet';
  const imports = dotnet ? new Map<string, MemberPurpose>() : importPurposes(nodesOf(ix, 'native-import'));
  const purposeOf = (n: StudioNode) => (n.kind === 'native-import' ? imports.get(n.id) : n.kind === 'external-member' ? memberPurpose(n) : undefined);
  const startup = new Set(anatomy.lanes.flatMap((l) => l.cards).find((c) => c.id === 'startup')?.rows.flatMap((r) => r.ids));
  const functions = nodesOf(ix, dotnet ? 'managed-method' : 'native-function').filter((f) => parts.partOf.get(f.id)!.owner === null && !startup.has(f.id));
  const lines = wanted.map((id) => {
    const purpose = PURPOSES.find((p) => p.id === id)!;
    const users = functions.map((f) => {
      const uses = [...new Map((ix.outgoing.get(f.id) ?? []).map((e) => ix.byId.get(e.target)!).filter((n) => n && purposeOf(n)?.purpose === id).map((n) => [n.id, n])).values()];
      // One that only closes a handle or prints isn't one that uses files.
      return { f, sure: uses.filter((n) => !purposeOf(n)!.weak), rest: uses.filter((n) => purposeOf(n)!.weak) };
    }).filter((u) => u.sure.length).sort((x, y) => y.sure.length - x.sure.length);
    if (!users.length) return `- **${purpose.title}:** REA found nothing in the program that uses ${purpose.noun}.`;
    const one = ({ f, sure, rest }: (typeof users)[number]) => {
      const calls = [...sure, ...rest].map((n) => link(parts.partOf.get(n.id)!.name, n.id));
      return `${partLink(parts.partOf.get(f.id)!)} calls ${all([...calls.slice(0, 4), ...(calls.length > 4 ? [`${calls.length - 4} more`] : [])])}`;
    };
    const more = users.length - 5;
    return `- **${purpose.title}:** ${users.slice(0, 5).map(one).join('. ')}.${more > 0 ? ` ${more === 1 ? 'One more function does' : `${more.toLocaleString('en-US')} more functions do`} too.` : ''}`;
  });
  return `${lines.join('\n')}\n\nThis is judged by the names of the functions they borrow. A program can also look functions up while it runs, which wouldn’t show here.${partly(app)}`;
}

/** What each permission means, in the words the map uses, and what in the app plainly goes with it. */
function permissions(app: AppIndex): string | null {
  const { ix, parts } = app;
  const asked = nodesOf(ix, 'android-permission').map((n) => ({ n, m: permissionMeaning(n.name) }));
  if (!asked.length) return null;
  const connects = app.anatomy.lanes.flatMap((l) => l.cards).find((c) => c.id === 'network')?.rows.flatMap((r) => r.ids).map((id) => ix.byId.get(id)!) ?? [];
  const woken = nodesOf(ix, 'android-component').filter((c) => c.intentActions.includes('android.intent.action.BOOT_COMPLETED'));
  const goesWith = (name: string): string => {
    const [ids, says] = name === 'android.permission.INTERNET' ? [connects, 'its code connects with'] : name === 'android.permission.RECEIVE_BOOT_COMPLETED' ? [woken, 'the phone starts'] : [[], ''];
    const named = [...new Set((ids as StudioNode[]).map((n) => partLink(parts.partOf.get(n.id)!)))];
    return named.length ? `: ${says} ${all(named.slice(0, 3))}` : '';
  };
  const line = ({ n, m }: (typeof asked)[number]) => `- ${link(m?.label ?? n.name, n.id)}${upTo(n.maxSdkVersion) ? `, ${upTo(n.maxSdkVersion)}` : ''}${goesWith(n.name)}`;
  const group = (title: string, found: typeof asked) => (found.length ? `**${title}**\n${capped(found.map(line), 14)}` : '');
  return [
    group('Android asks the user before the app gets these:', asked.filter((p) => p.m?.sensitive && !p.m.reserved)),
    group('These are granted without asking:', asked.filter((p) => p.m && !p.m.sensitive && !p.m.reserved)),
    group('Only apps from the phone’s maker get these:', asked.filter((p) => p.m?.reserved)),
    group('This site doesn’t know these:', asked.filter((p) => !p.m)),
    'A permission says what the app may do, not what it does with it. Libraries inside an app often ask for some of their own.',
  ].filter(Boolean).join('\n\n');
}

function libraries(app: AppIndex): string | null {
  const found = nodesOf(app.ix, 'external-module');
  if (!found.length) return null;
  return `REA recognised ${found.length === 1 ? 'one library' : `${found.length} libraries`} in the page’s scripts:\n\n${capped(usedBy(app, found, (n) => (n.kind === 'external-module' ? n.specifier : '')), 12)}\n\nMany libraries leave no name behind once a page is packed, so there may be more.${partly(app)}`;
}

const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** `path`: the answer retells this path, so the map can follow it. */
export interface DirectAnswer { answer: string; path?: string }

/** An exact answer from the map, as Markdown with links to parts, or null. */
export function directAnswer(app: AppIndex, question: string): DirectAnswer | null {
  const q = question.trim();
  const path = app.anatomy.paths.find((p) => same(q, `What happens when the page calls ${p.title}?`) || same(q, `What happens when the page sends ${p.title}?`) || same(q, `What does ${p.title} do?`)) ?? askedMessage(app, q);
  if (path) return { answer: followed(app, path), path: path.id };
  const answer = fromTheMap(app, q);
  return answer === null ? null : { answer };
}

function fromTheMap(app: AppIndex, q: string): string | null {
  if (same(q, 'How is this app put together?')) return overview(app);
  if (same(q, 'Why might it need the permissions it asks for?')) return permissions(app);
  if (same(q, 'Which libraries is this page built with?')) return libraries(app);
  if (same(q, 'Which servers does it mention, and from which code?')) return servers(app);
  if (same(q, 'What does it store, and which code writes it?')) return stored(app);
  if (same(q, 'How are its windows set up?')) return windows(app);
  if (same(q, 'What does it do with files and the network?')) return reaching(app, ['files', 'network']);
  if (same(q, 'Which of its methods touch files or the network?')) return reaching(app, ['files', 'network']);
  const addon = nodesOf(app.ix, 'native-addon').find((n) => same(q, `What is ${app.parts.partOf.get(n.id)!.name} likely to be for?`));
  if (addon) {
    const name = app.parts.partOf.get(addon.id)!.name;
    const purpose = knownPurpose(name);
    if (purpose) return `${link(name, addon.id)} is probably for ${purpose}, judging by its name. It’s a native add-on: compiled code that the app’s JavaScript loads. ${capital(app.ix.reader)} doesn’t look inside those.`;
  }
  return null;
}

/**
 * "Which file handles notes:save?" A question that only asks where a named message is sent or answered, when the
 * map has exactly one answer. Questions about what the code does with it still go to the model.
 */
function askedMessage(app: AppIndex, question: string): Path | null {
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
  return named.length > 1 || answered.length !== 1 ? null : answered[0]!;
}

export type { Anatomy };
