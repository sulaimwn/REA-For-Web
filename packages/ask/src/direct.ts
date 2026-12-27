// Questions the map can answer by itself: instantly, always with evidence, and without spending anyone's
// allowance. Anything it can't answer exactly goes to the model.
import { capital, isUnlikelyEndpoint, knownPurpose, nodesOf, permissionMeaning, plainText, PURPOSES, upTo, whereOf, type Anatomy, type Part, type Path, type Purpose, type Sentence } from '@rea-studio/anatomy';
import type { Evidence, StudioNode } from '@rea-studio/schema';
import { asksFor, everydayQuestion, type Everyday } from './everyday.js';
import { all, code, link, words } from './markdown.js';
import type { AppIndex } from './tools.js';

const partLink = (p: Part) => link(p.name, p.id);
const written = (s: Sentence) => s.map((p) => (typeof p === 'string' ? words(p) : p.ids[0] ? link(p.text, p.ids[0]) : words(p.text))).join('');
const exact = (e: readonly Evidence[] | Evidence) => {
  const at = whereOf(e);
  return at && /:\d+$/u.test(at) ? at : null;
};
const fromCode = (app: AppIndex) => `This comes from reading the code. ${app.ix.project.target.appKind === 'web' ? 'The page was opened once, in Chrome.' : 'The app wasn’t run.'}`;
const partly = (app: AppIndex) => (app.ix.project.analysis.coverage.status === 'complete' ? '' : ` ${capital(app.ix.reader)} could only read part of this app, so there may be more.`);

function overview(app: AppIndex): string | null {
  const [first, second, ...rest] = app.anatomy.summary;
  if (!first) return null;
  return [`${written(first)}${second ? ` ${written(second)}` : ''}`, rest.map((s) => `- ${written(s)}`).join('\n'), `${fromCode(app)}${partly(app)}`].filter(Boolean).join('\n\n');
}

const stepsOf = (path: Path) => path.steps.map((s, i) => `${i + 1}. ${written(s.text)}${s.where ? ` (${code(s.where)})` : ''}.`).join('\n');

function followed(app: AppIndex, path: Path): string {
  const guess = path.steps.some((s) => s.certainty === 'heuristic') ? ' One or more steps are this site’s guess, so check them.' : '';
  return [stepsOf(path), callsOf(app, path), `${fromCode(app)}${guess}${partly(app)}`].filter(Boolean).join('\n\n');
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
  const writer = onlyRead.length ? `No code was found that writes ${onlyRead.length === named.length ? (named.length === 1 ? 'it' : 'any of them') : all(onlyRead.slice(0, 5).map((n) => link(n.name!, n.id)).concat(onlyRead.length > 5 ? [`${onlyRead.length - 5} more`] : []))}. ` : '';
  return `${capped(usedBy(app, named, (n) => (n.kind === 'storage' ? n.name! : '')), 12)}\n\n${writer}${unread ? `It also stores values whose names ${app.ix.reader} couldn’t read. ` : ''}${fromCode(app)}${partly(app)}`;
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
  return `${lines.join('\n')}${checks.length ? `\n\n${checks.join('\n\n')}` : ''}\n\n${fromCode(app)}`;
}

/** Which of the program's own functions use files, the network and so on: read from each one's own calls, as the map has them. */
function reaching(app: AppIndex, wanted: Purpose[]): string | null {
  const { ix, parts, anatomy } = app;
  const lines = wanted.map((id) => {
    const purpose = PURPOSES.find((p) => p.id === id)!;
    const users = anatomy.borrowing.map((f) => {
      const uses = f.calls.filter((c) => c.purpose === id);
      // One that only closes a handle or prints isn't one that uses files.
      return { f, sure: uses.filter((c) => !c.weak), rest: uses.filter((c) => c.weak) };
    }).filter((u) => u.sure.length).sort((x, y) => y.sure.length - x.sure.length);
    if (!users.length) return `- **${purpose.title}:** ${capital(ix.reader)} found nothing in the program that uses ${purpose.noun}.`;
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
  if (app.anatomy.asksFor.length) return `${capped(app.anatomy.asksFor.map((s) => `- ${written(s)}`), 24)}\n\nA permission says what the extension may do, not what it does with it.${partly(app)}`;
  const asked = nodesOf(ix, 'android-permission').map((n) => ({ n, m: permissionMeaning(n.name) }));
  if (!asked.length) return null;
  const connects = app.anatomy.lanes.flatMap((l) => l.cards).find((c) => c.id === 'network')?.rows.flatMap((r) => r.ids).map((id) => ix.byId.get(id)!) ?? [];
  const woken = nodesOf(ix, 'android-component').filter((c) => c.intentActions.includes('android.intent.action.BOOT_COMPLETED'));
  // Maps made by this site say which code goes with which permission.
  const usedFor = (id: string): string => {
    const uses = app.anatomy.phone.filter((u) => u.standing === 'can' && u.permissions.includes(id) && u.parts.length > 0);
    return uses.length ? `: ${all(uses.slice(0, 2).map((u) => `${partLink(parts.partOf.get(u.parts[0]!)!)} ${u.does}`))}` : '';
  };
  const goesWith = (name: string): string => {
    const [ids, says] = name === 'android.permission.INTERNET' ? [connects, 'its code connects with'] : name === 'android.permission.RECEIVE_BOOT_COMPLETED' ? [woken, 'the phone starts'] : [[], ''];
    const named = [...new Set((ids as StudioNode[]).map((n) => partLink(parts.partOf.get(n.id)!)))];
    return named.length ? `: ${says} ${all(named.slice(0, 3))}` : '';
  };
  const line = ({ n, m }: (typeof asked)[number]) => `- ${link(m?.label ?? n.name, n.id)}${upTo(n.maxSdkVersion) ? `, ${upTo(n.maxSdkVersion)}` : ''}${goesWith(n.name) || usedFor(n.id)}`;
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
  return `${capital(app.ix.reader)} recognised ${found.length === 1 ? 'one library' : `${found.length} libraries`} in the page’s scripts:\n\n${capped(usedBy(app, found, (n) => (n.kind === 'external-module' ? n.specifier : '')), 12)}\n\nMany libraries leave no name behind once a page is packed, so there may be more.${partly(app)}`;
}

/** What the app does with parts of the phone, retold from the paths of the map. */
function phone(app: AppIndex, features: (Everyday & { about: 'phone' })['features']): DirectAnswer {
  let path: string | undefined;
  const told = features.map(({ id, what, use }): string => {
    if (!use) return `**${capital(what)}:** no code was found that uses ${what}${asksFor(app, id) ? ', though the app asks for the permission. A library may use it, or code that’s added later' : ''}.`;
    const names = use.ids.slice(0, 3).map((i) => partLink(app.parts.partOf.get(i)!));
    if (use.standing === 'refused') return `**${capital(what)}:** there’s code for it, ${all(names)}, but the app doesn’t ask for the permission that takes, so Android refuses it.`;
    if (use.standing === 'named') return `**${capital(what)}:** the code only names where the phone keeps them, ${all(names)}. Without a permission, it can only hand that to another app.`;
    const found = app.anatomy.paths.find((p) => p.id === `use:${id}`);
    if (!found) return `**${capital(what)}:** its code calls ${all(names)}${use.parts.length ? `, from ${all(use.parts.slice(0, 3).map((i) => partLink(app.parts.partOf.get(i)!)))}` : '. Nothing seen leads there from any of its screens or services'}.`;
    path ??= found.id;
    return `**${found.title}:**\n\n${stepsOf(found)}`;
  });
  return { answer: `${told.join('\n\n')}\n\n${fromCode(app)}${partly(app)}`, ...(path && features.length === 1 ? { path } : {}) };
}

function trackers(app: AppIndex): string {
  const card = app.anatomy.lanes.flatMap((l) => l.cards).find((c) => c.id === 'libraries:ads');
  const crashes = app.anatomy.lanes.flatMap((l) => l.cards).find((c) => c.id === 'libraries:services');
  const rows = (card?.rows ?? []).map((r) => {
    const users = app.parts.incoming.get(app.parts.partOf.get(r.ids[0]!)!.id)?.filter((l) => l.verb !== 'contains' && l.verb !== 'has').map((l) => partLink(app.parts.partOf.get(l.from)!)) ?? [];
    return `- ${link(r.label, r.ids[0]!)}${r.detail ? ` ${words(r.detail)}` : ''}${users.length ? `. Called by ${all([...new Set(users)].slice(0, 3))}` : ''}`;
  });
  const others = crashes?.rows.length ? ` It also has libraries for other companies’ services: ${all(crashes.rows.slice(0, 6).map((r) => link(r.label, r.ids[0]!)).concat(crashes.rows.length > 6 ? [`${crashes.rows.length - 6} more`] : []))}.` : '';
  // Reading that number is most of what an ad library needs to know whose phone this is.
  const adId = app.ix.project.nodes.find((n) => n.kind === 'package' && n.name === 'Google advertising ID');
  if (!rows.length) return `No library for ads or tracking was found in it, going by the names this site knows.${adId ? ` It can read the number that ads know this phone by, though, with ${link('Google advertising ID', adId.id)}.` : ''}${others}\n\nOne that’s new, or whose names were cut when the app was built, wouldn’t show here. An app can also count what you do with code of its own.${partly(app)}`;
  return `It brings along ${rows.length === 1 ? 'a library' : `${rows.length} libraries`} for ads or tracking:\n\n${capped(rows, 20)}\n\n${others.trim()} Being in the app doesn’t show what they send, or when.${partly(app)}`.replace('\n\n Being', '\n\nBeing');
}

/** What its installer does with a computer, by the installer's own instructions. */
function installing(app: AppIndex): string | null {
  const { installer } = app.ix.project;
  if (!installer) return null;
  const deeds = app.anatomy.installing;
  const after = `\n\nThis goes by the instructions in ${words(installer.file)}. Nothing was installed to find out, and the app itself can do more once it runs.`;
  if (!deeds.length) return `Its installer copies the app’s files and makes its shortcuts. Nothing was found in there that goes further.${after}`;
  return `Besides copying its files:\n\n${deeds.map((d) => `- **${d.title}.** ${words(plainText(d.text))}`).join('\n')}${after}`;
}

/** What npm runs when a package is installed, and what that code does: the check of the map, and each step with its place. */
function npmInstalling(app: AppIndex): string | null {
  const { ix, anatomy } = app;
  if (!ix.project.npm) return null;
  const check = anatomy.checks.find((c) => c.id === 'installs');
  const { needs, optional } = ix.project.npm;
  if (!check) return `Nothing of its own. Its package.json has no script for npm to run then, and nothing to compile. Its code runs only once something uses it.${needs.length + optional.length ? ' The packages that come with it may have something run. The map of a whole `node_modules` folder shows which.' : ''}`;
  const steps = anatomy.paths.filter((p) => p.id.startsWith('installing:')).flatMap((p) => p.steps).map((s, i) => `${i + 1}. ${written(s.text)}${s.where ? ` (${words(s.where)})` : ''}`);
  return `${written(check.text)}\n\n${steps.join('\n')}\n\nThis was read from its code, and nothing was run. ${fromCode(app)}${partly(app)}`;
}

const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** `path`: the answer retells this path, so the map can follow it. */
export interface DirectAnswer { answer: string; path?: string }

/** An exact answer from the map, as Markdown with links to parts, or null. */
export function directAnswer(app: AppIndex, question: string): DirectAnswer | null {
  const q = question.trim();
  const path = app.anatomy.paths.find((p) => same(q, `What happens when the page calls ${p.title}?`) || same(q, `What happens when the page sends ${p.title}?`) || same(q, `What happens when it sends ${p.title}?`) || same(q, `What does ${p.title} do?`) || same(q, p.title)) ?? askedMessage(app, q);
  if (path) return { answer: followed(app, path), path: path.id };
  const answer = fromTheMap(app, q);
  if (answer !== null) return { answer };
  const about = everydayQuestion(app, q);
  if (!about) return null;
  if (about.about === 'phone') return phone(app, about.features);
  const plain = { trackers, permissions, servers, stores: stored, installing, 'npm-installing': npmInstalling, websites, rights: websites }[about.about](app);
  return plain === null ? null : { answer: plain };
}

/** What a browser extension can see of the websites that somebody visits, and what an editor's can do with their computer. */
const websites = (app: AppIndex): string | null => (app.anatomy.sees.length ? `${app.anatomy.sees.map((s) => `- ${written(s)}`).join('\n')}\n\nWhat it could do and what it does aren’t the same: this lists what it may see, and what was found in its code. ${fromCode(app)}${partly(app)}` : null);

function fromTheMap(app: AppIndex, q: string): string | null {
  if (same(q, 'What can it see of the websites I visit?') || same(q, 'What can it do with my computer?')) return websites(app);
  if (same(q, 'How is this app put together?')) return overview(app);
  if (same(q, 'Why might it need the permissions it asks for?')) return permissions(app);
  if (same(q, 'Which libraries is this page built with?')) return libraries(app);
  if (same(q, 'Which servers does it mention, and from which code?')) return servers(app);
  if (same(q, 'What does it store, and which code writes it?')) return stored(app);
  if (same(q, 'What does installing it do to the computer?')) return installing(app);
  if (same(q, 'What happens when I install it?')) return npmInstalling(app);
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
