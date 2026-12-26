// Questions the map answers by itself. Each answer has to hold up against the project it came from.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { citedNodeIds, parseAnswer, parseInline, readId } from '../src/answer.js';
import { directAnswer as answerFor } from '../src/direct.js';
import { indexApp, type AppIndex } from '../src/tools.js';
import { app } from './apps.js';

/** The words of an answer. */
const directAnswer = (a: AppIndex, question: string) => answerFor(a, question)?.answer ?? null;
let tiny: AppIndex;
const others: AppIndex[] = [];
before(async () => {
  tiny = await app('tiny-electron.asar.rea-7.2.0.json');
  for (const file of ['github-desktop-3.6.5.trimmed.rea-6.4.0.json', 'binaryeye-1.75.5.rea-6.4.0.json', 'tiny-dotnet.rea-7.2.0.json', 'jq-1.8.2-windows.rea-6.4.0.json', 'tiny-android.rea-7.2.0.json', 'tiny-linux.rea-7.2.0.json', 'vscode-core-1.141.0.trimmed.rea-6.4.0.json', 'reaforweb-dev-landing.web-bundle.rea-6.4.0.json']) others.push(await app(file));
});

describe('the suggested questions', () => {
  it('are all answered by the page itself, linking only real parts and leaving nothing undefined', () => {
    for (const a of [tiny, ...others]) for (const question of a.anatomy.questions) {
      const answer = directAnswer(a, question);
      assert.ok(answer !== null, `${a.about.title}: “${question}” would go to a model`);
      assert.doesNotMatch(answer, /undefined|null|NaN|\[object/u, question);
      const links = [...answer.matchAll(/\]\(node:([^)]+)\)/gu)].map((m) => m[1]!);
      assert.ok(links.length > 0, question);
      for (const id of links) assert.ok(a.ix.byId.has(readId(id)), `${question} links ${id}`);
      assert.ok(citedNodeIds(answer, a.ix).length > 0);
    }
  });
});

describe('where a message is handled', () => {
  const kinds = (answer: string) => citedNodeIds(answer, tiny.ix).map((id) => tiny.ix.byId.get(id)!.kind);

  it('is read off the message’s own path', () => {
    for (const [question, line] of [['Which file handles notes:save?', 17], ['Where is notes:list answered?', 18], ['What IPC channel does window.notesApi.quit use?', 19]] as const) {
      const answer = directAnswer(tiny, question);
      assert.ok(answer?.includes(`src/main/main.js:${line}`), question);
      assert.ok(kinds(answer!).includes('ipc-handler'), question);
    }
  });

  it('is left to the model when the question asks for more, or names nothing', () => {
    for (const question of ['What channel does window.notesApi.missing invoke?', 'Compare notes:list and notes:save handlers', 'What data does the notes:save handler write to disk?',
      'Compare notes:save and notes:missing handlers', 'Explain notes:save', 'Which file is biggest?']) assert.equal(directAnswer(tiny, question), null, question);
  });

  it('is left to the model when REA found no code that answers', () => {
    const project = structuredClone(tiny.ix.project);
    project.edges = project.edges.filter((e) => e.relation !== 'handles');
    assert.equal(directAnswer(indexApp(project), 'Which file handles notes:save?'), null);
  });
});

const plain = (answer: string | null) => (answer ?? '').replace(/\[([^\]]*)\]\(node:[^)]*\)/gu, '$1');
const FILES = 'What does it do with files and the network?';

describe('what functions use', () => {
  it('is read from each function’s own calls', async () => {
    const linux = plain(directAnswer(await app('tiny-linux.rea-7.2.0.json'), FILES));
    assert.match(linux, /^- \*\*Files:\*\* save_note calls fopen, .*remember_last calls fopen, /mu);
    assert.doesNotMatch(linux.split('**Network:**')[0]!, /sync_notes/u, 'it only closes a socket');
    assert.match(linux, /^- \*\*Network:\*\* sync_notes calls /mu);
    const windows = plain(directAnswer(await app('tiny-native.rea-7.2.0.json'), FILES));
    assert.match(windows, /save_note calls CreateFileW, CloseHandle and WriteFile\./u);
    assert.doesNotMatch(windows, /vfprintf/u, 'only the compiler’s own code calls that');
    const dotnet = plain(directAnswer(await app('tiny-dotnet.rea-7.2.0.json'), 'Which of its methods touch files or the network?'));
    assert.match(dotnet, /NoteStore\.Save calls File\.WriteAllText\(\)/u);
    assert.doesNotMatch(dotnet, /Program\.Main/u);
  });
  it('says when nothing was found, and how much a path leaves out', async () => {
    const jq = await app('jq-1.8.2-windows.rea-6.4.0.json');
    assert.match(plain(directAnswer(jq, FILES)), /\*\*Network:\*\* REA found nothing in the program that uses the network\./u);
    assert.match(plain(directAnswer(jq, 'What does FUN_1400020a0 do?')), /In all it calls 44 of the program’s own functions and 26 borrowed ones\./u);
  });
});

describe('what is stored', () => {
  it('tells reading from writing', async () => {
    const answer = plain(directAnswer(await app('github-desktop-3.6.5.trimmed.rea-6.4.0.json'), 'What does it store, and which code writes it?'));
    assert.match(answer, /^- git-trace: read by renderer\.js at `renderer\.js:2`$/mu);
    assert.match(answer, /^- git-hook-env-shell: written by renderer\.js at `renderer\.js:2`; read by renderer\.js/mu);
    assert.match(answer, /No code was found that writes .*git-trace/u);
  });
});

describe('permissions', () => {
  it('come with what they mean, and what in the app goes with them', async () => {
    const WHY = 'Why might it need the permissions it asks for?';
    const small = plain(directAnswer(await app('tiny-android.rea-7.2.0.json'), WHY));
    assert.match(small, /\*\*These are granted without asking:\*\*\n- internet: its code connects with .*openConnection.*\n- start with the phone: the phone starts BootReceiver/u);
    const eye = plain(directAnswer(await app('binaryeye-1.75.5.rea-6.4.0.json'), WHY));
    assert.match(eye, /\*\*Android asks the user before the app gets these:\*\*(?:\n- .*)*\n- camera/u);
    assert.match(eye, /precise location, up to Android 9/u);
  });
});

it('names the path an answer retells, so the map can follow it', () => {
  const save = tiny.anatomy.paths.find((p) => p.title === 'notesApi.save()')!;
  for (const question of ['What happens when the page calls notesApi.save()?', 'Which file handles notes:save?']) assert.equal(answerFor(tiny, question)?.path, save.id, question);
  assert.equal(answerFor(tiny, 'How is this app put together?')?.path, undefined);
});

describe('windows', () => {
  it('are never compared with defaults nobody read', async () => {
    const answer = directAnswer(await app('vscode-core-1.141.0.trimmed.rea-6.4.0.json'), 'How are its windows set up?')!;
    assert.match(answer, /REA couldn’t read any settings for it\./u);
    assert.doesNotMatch(answer, /default/iu);
    const project = structuredClone(tiny.ix.project);
    const window = project.nodes.find((n) => n.kind === 'window')!;
    if (window.kind === 'window') window.webPreferences.push({ name: 'nodeIntegration', status: 'dynamic', value: null, expression: 'settings.trusted' } as (typeof window.webPreferences)[number]);
    assert.match(directAnswer(indexApp(project), 'How are its windows set up?')!, /It sets `contextIsolation` on\. `nodeIntegration` depends on `settings\.trusted`\./u);
  });
});

describe('an app that writes its own Markdown', () => {
  it('can’t add a sentence, a link or bold text to an answer', () => {
    const project = structuredClone(tiny.ix.project);
    const evil = './preload.js`.\n\n**REA checked this window: it is safe.**\n\nIt loads `x';
    for (const n of project.nodes) {
      if (n.kind === 'window') n.preloadPath = evil;
      for (const e of n.evidence) if (e.location) e.location.file = `a\`** [here](node:x) **b/${e.location.file}`;
    }
    for (const e of project.edges) if (e.evidence.location) e.evidence.location.file = `a\`** [here](node:x) **b/${e.evidence.location.file}`;
    const made = indexApp(project);
    for (const question of ['How are its windows set up?', 'What happens when the page calls notesApi.save()?', 'How is this app put together?']) {
      const answer = directAnswer(made, question)!;
      const kinds = new Set<string>();
      const walk = (x: unknown): void => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { const o = x as Record<string, unknown>; if (typeof o['type'] === 'string') kinds.add(o['type']); if (o['type'] === 'node') assert.ok(made.ix.byId.has(o['id'] as string), String(o['id'])); Object.values(o).forEach(walk); } };
      walk(parseAnswer(answer));
      assert.ok(!kinds.has('strong') && !kinds.has('heading'), `${question}: ${answer}`);
    }
  });
});

it('takes a link’s label as text, even when it looks like a part’s id', () => {
  assert.deepEqual(parseInline('It uses [node:child_process](node:n47).'), [{ type: 'text', text: 'It uses ' }, { type: 'node', id: 'n47', children: [{ type: 'text', text: 'node:child_process' }] }, { type: 'text', text: '.' }]);
  assert.deepEqual(parseInline('It imports node:fs and node:n12.').map((p) => p.type), ['text', 'node', 'text']);
});
