// The apps we wrote ourselves, whose source and answer keys are in fixtures/sample-apps. The map has to say what
// their code says.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { plainText, type Anatomy } from '../src/index.js';
import { draw, type App } from './apps.js';

const path = (a: Anatomy, title: string) => {
  const found = a.paths.find((p) => p.title === title);
  assert.ok(found, `no path called ${title}; there are ${a.paths.map((p) => p.title).join(', ')}`);
  return found.steps.map((s) => `${plainText(s.text)}${s.where ? ` @ ${s.where}` : ''}`);
};
const rows = (a: Anatomy, card: string) => {
  const found = a.lanes.flatMap((l) => l.cards).find((c) => c.title === card);
  assert.ok(found, `no card called ${card}; there are ${a.lanes.flatMap((l) => l.cards.map((c) => c.title)).join(', ')}`);
  return found.rows.map((r) => r.label);
};
const summary = (a: Anatomy) => a.summary.map(plainText).join('\n');
const wires = ({ anatomy: a }: App) => {
  const names = new Map(a.lanes.flatMap((l) => l.cards.flatMap((c) => [[c.id, c.title] as const, ...c.rows.map((r) => [r.id, r.label] as const)])));
  return a.wires.map((w) => `${names.get(w.from)} → ${names.get(w.to)}`);
};

describe('Tiny Notes for Electron', () => {
  let app: App;
  before(async () => { app = await draw('tiny-electron.asar.rea-7.2.0.json'); });

  it('follows a click on save to the file it writes', () => {
    assert.deepEqual(path(app.anatomy, 'notesApi.save()'), [
      'renderer.js calls notesApi.save() @ src/renderer/renderer.js:5',
      'preload.js sends notes:save and waits for the answer @ src/preload.js:4',
      'main.js answers notes:save @ src/main/main.js:17',
      'saveNote() writes a file with fs.writeFileSync, and also reads a file @ src/main/notes-store.js:18',
    ]);
    assert.equal(path(app.anatomy, 'notesApi.list()').at(-1), 'listNotes() reads a file with fs.readFileSync @ src/main/notes-store.js:9');
    assert.equal(path(app.anatomy, 'notesApi.quit()').at(-1), 'That code quits the app with app.quit @ src/main/main.js:19');
  });

  it('says how sure each step is: what REA saw, what it worked out, and what this site did', () => {
    const steps = app.anatomy.paths.find((p) => p.title === 'notesApi.save()')!.steps;
    assert.deepEqual(steps.map((s) => s.certainty), ['heuristic', 'inferred', 'inferred', 'heuristic']);
  });

  it('sums it up', () => {
    const text = summary(app.anatomy);
    assert.match(text, /^It starts in main\.js and opens one window, showing index\.html\.$/mu);
    assert.match(text, /through window\.notesApi, which offers save\(\), list\(\) and quit\(\)/u);
    assert.match(text, /notes:save writes a file, app:quit quits the app and notes:list reads a file\./u);
  });

  it('keeps files, messages and handlers apart, and in the order they’re met', () => {
    assert.deepEqual(app.anatomy.lanes.map((l) => l.title), ['Page', 'Bridge', 'Messages', 'Main process', 'System']);
    assert.deepEqual(rows(app.anatomy, 'window.notesApi'), ['save()', 'list()', 'quit()']);
    assert.deepEqual(rows(app.anatomy, 'main.js'), ['notes:save', 'notes:list', 'app:quit']);
    assert.ok(wires(app).includes('save() → notes:save'));
  });

  it('finds nothing worrying in its window, which is set up well', () => assert.deepEqual(app.anatomy.checks, []));
});

describe('a window that isn’t set up well', () => {
  it('is pointed out, in words', async () => {
    const { project } = await draw('tiny-electron.asar.rea-7.2.0.json');
    const w = project.nodes.find((n) => n.kind === 'window')!;
    assert.ok(w.kind === 'window');
    w.webPreferences = [{ name: 'nodeIntegration', value: true, expression: null, status: 'literal' }, { name: 'contextIsolation', value: false, expression: null, status: 'literal' }] as typeof w.webPreferences;
    const { anatomy } = await draw(project);
    assert.equal(anatomy.checks[0]!.title, 'A page can use Node.js');
    assert.match(plainText(anatomy.checks[0]!.text), /main\.js:6 turns on nodeIntegration and turns off contextIsolation\. Code on the page can then read files and start programs\./u);
  });
});

describe('Tiny Notes for .NET', () => {
  let app: App;
  before(async () => { app = await draw('tiny-dotnet.rea-7.2.0.json'); });

  it('tells its own methods from the ones it borrows, by class and by use', () => {
    assert.deepEqual(rows(app.anatomy, 'NoteStore').sort(), ['Load()', 'Save()', 'new()']);
    assert.deepEqual(rows(app.anatomy, 'Files').sort(), ['Directory.CreateDirectory()', 'Environment.GetFolderPath()', 'File.ReadAllText()', 'File.WriteAllText()', 'Path.Combine()']);
    assert.ok(rows(app.anatomy, 'Network').includes('HttpClient.PostAsync()'));
    assert.ok(rows(app.anatomy, 'Network').includes('HttpResponseMessage.IsSuccessStatusCode'), 'a property, not get_…');
  });

  it('counts an async method’s hidden half as the method itself', () => {
    assert.match(summary(app.anatomy), /Sync uses the network \(PushAsync\(\)\)/u);
    assert.ok(!rows(app.anatomy, 'Sync').some((r) => r.includes('MoveNext')));
  });

  it('names the native functions, the address in its code, and the file it can’t read', () => {
    assert.match(summary(app.anatomy), /MessageBoxW \(user32\.dll\), seal_note \(tinycrypto\.dll\) and GetTickCount64 \(kernel32\.dll\)/u);
    assert.deepEqual(rows(app.anatomy, 'Web addresses'), ['api.example.com/notes']);
    assert.deepEqual(app.anatomy.checks.map((c) => c.title), ['Part of it is in other files']);
  });
});

for (const [name, file, main] of [['Windows', 'tiny-native.rea-7.2.0.json', 'wWinMain'], ['Linux', 'tiny-linux.rea-7.2.0.json', 'main']] as const) {
  describe(`Tiny Notes for ${name}`, () => {
    let app: App;
    before(async () => { app = await draw(file); });

    it('finds its own three functions among the compiler’s, and what each is for', () => {
      assert.equal(app.anatomy.lanes[0]!.cards[0]!.title, main);
      assert.deepEqual(rows(app.anatomy, 'Three functions'), ['save_note', 'remember_last', 'sync_notes']);
      const text = summary(app.anatomy);
      assert.match(text, /^save_note reads or writes files/mu);
      assert.match(text, /^sync_notes uses the network and mentions https:\/\/api\.example\.com\/notes\.$/mu);
      assert.match(text, name === 'Windows' ? /^remember_last reads or writes the registry and mentions Software\\TinyNotes\.$/mu : /^remember_last reads or writes files and mentions settings\.ini\.$/mu);
    });

    it('folds away what every program borrows', () => {
      const cards = app.anatomy.lanes.find((l) => l.id === 'borrowed')!.cards;
      assert.equal(cards.filter((c) => c.quiet).length, 1);
      assert.ok(cards.length <= 6, `${cards.length} cards`);
    });
  });
}

describe('Tiny Notes for Android', () => {
  let app: App;
  before(async () => { app = await draw('tiny-android.rea-7.2.0.json'); });

  it('starts at the home screen and when the phone starts', () => {
    assert.match(path(app.anatomy, 'Opening the app')[0]!, /^Tapping the icon opens MainActivity/u);
    const boot = path(app.anatomy, 'When the phone starts');
    assert.match(boot[0]!, /^The system wakes BootReceiver/u);
    assert.match(boot[1]!, /^BootReceiver starts SyncService/u);
  });

  it('says what it stores, what pages may call and what it asks for', () => {
    const text = summary(app.anatomy);
    assert.match(text, /It asks for two permissions: internet and start with the phone\./u);
    assert.match(text, /It stores data in notes\.db\./u);
    assert.match(text, /window\.notesBridge, which offers save\(\) and version\(\)/u);
  });

  it('knows that nothing guards the receiver', () => assert.equal(plainText(app.anatomy.checks[0]!.text), 'One part of this app is open to every other app on the phone: BootReceiver.'));
});

describe('apps other people wrote', () => {
  it('finds where jq’s own code starts, though every name is gone', async () => {
    const { anatomy } = await draw('jq-1.8.2-windows.rea-6.4.0.json');
    assert.match(summary(anatomy), /^Its own code probably starts in FUN_1400042d0\. The start-up code calls 10 functions; this one leads to 451 others/u);
    assert.match(summary(anatomy), /None of its own kept their names, which is normal for a release build\./u);
  });

  it('says what Binary Eye asks for on which phones', async () => {
    assert.match(summary((await draw('binaryeye-1.75.5.rea-6.4.0.json')).anatomy), /camera, precise location \(up to Android 9\) and write shared files \(up to Android 9\)/u);
  });

  it('leads with what GitHub Desktop can do, and says which of its code wasn’t read', async () => {
    const { anatomy } = await draw('github-desktop-3.6.5.trimmed.rea-6.4.0.json');
    assert.match(summary(anatomy), /passwords in the system’s own store \(keytar\.node\)/u);
    assert.ok(anatomy.checks.some((c) => c.title === 'Some of its main code wasn’t read in full'));
  });

  it('counts VS Code’s messages once each and groups them by name', async () => {
    const { anatomy } = await draw('vscode-core-1.141.0.trimmed.rea-6.4.0.json');
    assert.match(summary(anatomy), /^18 named messages cross/mu);
    assert.ok(rows(anatomy, 'vscode:browserView:').length >= 3);
  });
});
