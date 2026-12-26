// The explorer's own reasoning: links that hold a view, what lights up, search, repeated notes and reports.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';
import { buildAnatomy, buildParts, idCodec, indexProject, prepareAnatomy } from '@rea-studio/anatomy';
import { toStudioProject } from '@rea-studio/rea-adapter';
import { factsOf } from '../lib/facts.ts';
import { findParts, indexParts, listable } from '../lib/find.ts';
import { leadsOf } from '../lib/leads.ts';
import { groupNotes, plainNote, reasonWords } from '../lib/notes.ts';
import { reportSections, reportText } from '../lib/report.ts';
import { route } from '../lib/route.ts';
import { hopsOf, light, lightFrom, lightPath, placesOn } from '../lib/trace.ts';
import { besideAddress, fromBesideAddress, MAX_CITES, searchFromView, START, viewFromSearch } from '../lib/view.ts';

const project = (file) => toStudioProject(JSON.parse(readFileSync(new URL(`../../../fixtures/samples/${file}`, import.meta.url), 'utf8')), { reaVersion: /rea-([\d.]+)\.json/u.exec(file)[1] });
const load = async (file) => { const p = project(file); await prepareAnatomy(p.target.appKind); const ix = indexProject(p); const parts = buildParts(ix); return { p, ix, parts, anatomy: buildAnatomy(p, ix, parts), ids: idCodec(ix) }; };
let tiny; let jq;
before(async () => { tiny = await load('tiny-electron.asar.rea-7.2.0.json'); jq = await load('jq-1.8.2-windows.rea-6.4.0.json'); });

describe('a link to a view', () => {
  it('comes back as the same view, for every app kind', () => {
    for (const { ix, ids, anatomy } of [tiny, jq]) {
      const [a, b, c] = [...ix.byId.keys()].slice(3, 6);
      for (const view of [START, { ...START, tab: 'files', part: a }, { ...START, part: b, around: b }, { ...START, cites: [a, b, c] }, { ...START, path: anatomy.paths[0]?.id ?? null }])
        assert.deepEqual(viewFromSearch(searchFromView(view, ids), ids), view);
    }
  });
  it('keeps which row was picked, when a part has several', () => {
    const { ids, anatomy } = tiny;
    const save = anatomy.lanes.flatMap((l) => l.cards.flatMap((c) => c.rows)).find((r) => r.label === 'save()');
    const view = { ...START, part: save.ids[0], at: save.id };
    const link = searchFromView(view, ids);
    assert.match(link, /^\?part=[0-9a-f]{8}&at=[0-9a-f]{8}%23save$/u);
    assert.deepEqual(viewFromSearch(link, ids), view);
    assert.equal(viewFromSearch('?at=x', ids).at, null, 'a row without its part says nothing');
  });
  it('leaves the panel out, and brings it back from what the browser keeps beside it', () => {
    const view = { ...START, side: 'ask', open: true };
    assert.equal(searchFromView(view, tiny.ids), '');
    assert.deepEqual(fromBesideAddress(besideAddress(view)), { side: 'ask', open: true });
    for (const odd of [undefined, null, 3, { side: '<b>', open: 'yes' }]) assert.deepEqual(fromBesideAddress(odd), { side: 'about', open: false });
  });
  it('is short, and leaves other parameters alone', () => {
    const { ix, ids } = tiny;
    const link = searchFromView({ ...START, part: [...ix.byId.keys()][4] }, ids, '?utm=x&node=old&view=files');
    assert.match(link, /^\?utm=x&part=[0-9a-f]{8}$/u);
  });
  it('from before the redesign still works, and a made-up one shows the whole map', () => {
    const { ix, ids } = tiny;
    const id = [...ix.byId.keys()][4];
    assert.equal(viewFromSearch(`?node=${encodeURIComponent(id)}&focus=${encodeURIComponent(id)}`, ids).part, id);
    assert.deepEqual(viewFromSearch('?part=nope&view=nope&cite=nope&around=nope', ids), START);
    assert.equal(viewFromSearch(`?${[...ix.byId.keys()].concat([...ix.byId.keys()]).map((c) => `cite=${encodeURIComponent(c)}`).join('&')}`, ids).cites.length, Math.min(MAX_CITES, ix.byId.size));
  });
});

describe('what lights up', () => {
  it('is a path’s own places and wires, and nothing else', () => {
    const { lanes, wires, paths } = tiny.anatomy;
    const save = paths.find((p) => p.title === 'notesApi.save()');
    const lit = lightPath(save, lanes, wires);
    assert.deepEqual([...lit.anchors].sort(), [...new Set(placesOn(save))].sort());
    const store = lanes.flatMap((l) => l.cards.flatMap((c) => c.rows)).find((r) => r.label === 'notes-store.js');
    assert.ok(lit.anchors.has(store.id), 'the file that the last step’s code is in');
    const other = paths.find((p) => p.title === 'notesApi.quit()');
    assert.equal([...lightPath(other, lanes, wires).wires].filter((w) => lit.wires.has(w)).length, 0);
    const hops = hopsOf(save, lanes, wires);
    assert.deepEqual(hops.map((h) => h.n), save.steps.map((_, i) => i + 1));
    assert.ok(hops.slice(0, 3).every((h) => h.wire !== null && h.forward), 'the first three steps each run along a drawn line');
  });
  it('around a part is what’s joined to it', () => {
    const { lanes, wires, paths } = jq.anatomy;
    const wire = wires[0];
    const lit = lightFrom(wire.from, lanes, wires, paths);
    assert.ok(lit.anchors.has(wire.from) && lit.wires.has(wire.id) && (lit.anchors.has(wire.to) || wire.through.some((id) => id !== wire.from && lit.anchors.has(id))));
    for (const id of lit.wires) { const w = wires.find((x) => x.id === id); assert.ok(lit.anchors.has(w.from) || lit.anchors.has(w.to) || w.through.some((t) => lit.anchors.has(t))); }
  });
  it('for an answer is what it cites, joined up where a line runs between two of them', () => {
    const { lanes, wires } = tiny.anatomy;
    const wire = wires[0];
    assert.ok(light([wire.from, wire.to], lanes, wires).wires.has(wire.id));
    assert.equal(light([wire.from], lanes, wires).wires.size, 0);
  });
});

describe('a line on the map', () => {
  /** Every place a drawn line passes, close together. */
  const along = (d) => {
    const out = [];
    let here = [0, 0];
    for (const [, kind, rest] of d.matchAll(/([MLC])([^MLC]+)/gu)) {
      const n = rest.trim().split(/[ ,]+/u).map(Number);
      const from = here;
      here = n.slice(-2);
      if (kind === 'M') continue;
      const [a, b] = kind === 'C' ? [n.slice(0, 2), n.slice(2, 4)] : [from, here];
      for (let k = 0; k <= 100; k++) {
        const t = k / 100;
        out.push([0, 1].map((i) => (1 - t) ** 3 * from[i] + 3 * (1 - t) ** 2 * t * a[i] + 3 * (1 - t) * t ** 2 * b[i] + t ** 3 * here[i]));
      }
    }
    return out;
  };
  const lane = (i, ...cards) => ({ left: i * 200, right: i * 200 + 150, top: 40, cards: cards.map(([top, bottom]) => ({ top, bottom })) });
  const end = (i, y) => ({ lane: i, left: i * 200, right: i * 200 + 150, y });
  const inCard = (lanes, [x, y]) => lanes.some((l) => x > l.left && x < l.right && l.cards.some((c) => y > c.top && y < c.bottom));

  it('never goes behind a card, whichever way it runs', () => {
    const lanes = [lane(0, [54, 400]), lane(1, [54, 200], [214, 330]), lane(2, [54, 120], [134, 500]), lane(3, [54, 700])];
    const lines = [];
    for (const [a, b] of [[0, 3], [3, 0], [0, 2], [2, 0], [1, 3]]) for (const [y1, y2] of [[70, 90], [90, 380], [380, 70], [300, 310]]) lines.push({ id: `${a}-${b}-${y1}-${y2}`, from: end(a, y1), to: end(b, y2) });
    const drawn = route(lines, lanes);
    assert.equal(drawn.size, lines.length);
    for (const l of lines) {
      const { d, back } = drawn.get(l.id);
      const spots = along(d);
      assert.ok(!spots.some((s) => inCard(lanes, s)), `${l.id}: ${d}`);
      assert.deepEqual(spots.at(-1).map(Math.round), [back ? l.to.right : l.to.left, l.to.y], l.id);
    }
  });
  it('is a plain curve when nothing is in the way, and bows out between two rows of one lane', () => {
    const lanes = [lane(0, [54, 400]), lane(1), lane(2, [54, 400])];
    assert.equal([...route([{ id: 'a', from: end(0, 70), to: end(2, 300) }], lanes).get('a').d.matchAll(/C/gu)].length, 1);
    const xs = along(route([{ id: 'b', from: end(0, 70), to: end(0, 300) }], lanes).get('b').d).map(([x]) => x);
    assert.ok(Math.max(...xs) > 160 && Math.min(...xs) >= 149);
    const last = along(route([{ id: 'c', from: end(2, 70), to: end(2, 300) }], lanes).get('c').d).map(([x]) => x);
    assert.ok(Math.min(...last) < 390, 'in the last lane there’s only room on the left');
  });
  it('shares a gap with others without lying on top of them', () => {
    const lanes = [lane(0, [54, 400]), lane(1, [54, 200], [214, 500]), lane(2, [54, 400])];
    const lines = Array.from({ length: 5 }, (_, i) => ({ id: String(i), from: end(0, 180 + i * 8), to: end(2, 200 + i * 5) }));
    const heights = [...route(lines, lanes).values()].map(({ d }) => Number(/L[\d.]+ ([\d.]+)C/u.exec(d)[1]));
    assert.equal(new Set(heights).size, 5);
    assert.ok(heights.every((y) => y >= 203 && y <= 211), String(heights));
  });
});

it('puts every line into words where it starts, naming the rows a bundled one stands for', async () => {
  for (const file of ['tiny-electron.asar.rea-7.2.0.json', 'jq-1.8.2-macos.rea-6.4.0.json', 'binaryeye-1.75.5.rea-6.4.0.json', 'vscode-core-1.141.0.trimmed.rea-6.4.0.json', 'github-desktop-3.6.5.trimmed.rea-6.4.0.json']) {
    const { anatomy } = await load(file);
    const said = leadsOf(anatomy.lanes, anatomy.wires);
    const label = new Map(anatomy.lanes.flatMap((l) => l.cards.flatMap((c) => [[c.id, c.title], ...c.rows.map((r) => [r.id, r.label])])));
    for (const w of anatomy.wires) {
      // Messages without a name are listed by their file. From there back to the file goes without saying.
      if (label.get(w.to) === label.get(w.from)) continue;
      assert.match(said.get(w.from) ?? '', /\bto \S/u, `${file}: ${w.id}`);
      if (w.both) assert.ok(said.has(w.to), w.id);
    }
    for (const [id, text] of said) assert.notEqual(text, `leads to ${label.get(id)}`, 'nothing leads to itself');
  }
  const eye = await load('binaryeye-1.75.5.rea-6.4.0.json');
  const byName = eye.anatomy.lanes.flatMap((l) => l.cards.flatMap((c) => c.rows)).find((r) => r.label === 'start a part by its name');
  assert.match(leadsOf(eye.anatomy.lanes, eye.anatomy.wires).get(byName.id), /^leads to \w+Activity, \w+Activity and \w+Activity$/u);
  const guess = [...leadsOf(tiny.anatomy.lanes, tiny.anatomy.wires).values()].filter((t) => /this site’s guess/u.test(t));
  assert.ok(guess.length > 0, 'a guess is called one');
});

describe('finding a part', () => {
  it('looks at what parts are for, and leaves text that only looks like an address for last', async () => {
    const { ix, parts } = await load('github-desktop-3.6.5.trimmed.rea-6.4.0.json');
    const index = indexParts(listable(parts), ix);
    assert.equal(findParts(index, 'microphone')[0].name, 'pv_recorder.node');
    const found = findParts(index, 'password');
    assert.equal(found[0].name, 'keytar.node');
    assert.equal(found.at(-1).name, 'password', 'an unlikely address, even though its name is exactly this');
  });
  it('puts exact names first and keeps every match reachable', () => {
    const index = indexParts(listable(tiny.parts), tiny.ix);
    const found = findParts(index, 'notes:save');
    assert.equal(found[0].name, 'notes:save');
    assert.ok(findParts(index, 'main.js').length >= findParts(index, 'main.js handler').length);
    assert.deepEqual(findParts(index, 'zzz'), []);
    assert.deepEqual(findParts(index, '  '), []);
    const first = listable(tiny.parts)[0];
    assert.equal(findParts(index, first.id.toUpperCase())[0], first, 'by id, however it was typed');
  });
});

it('says a note that repeats once, with a count', () => {
  const groups = groupNotes(['app/a.js: 3 calls left out', 'app/b.js: 17 calls left out', 'Something else', 'app/c.js: 1,204 calls left out']);
  assert.deepEqual(groups, [{ text: 'app/a.js: 3 calls left out', count: 3 }, { text: 'Something else', count: 1 }]);
  assert.match(reasonWords('The child exceeds the parent\'s remaining result budget'), /ran out of room/u);
  assert.equal(reasonWords('Unexpected token'), 'Unexpected token');
  assert.equal(reasonWords(null), 'REA didn’t give a reason');
});

it('says the adapter’s notes in plain words, for every example', () => {
  const notes = new Set();
  for (const file of readdirSync(new URL('../../../fixtures/samples/', import.meta.url)).filter((f) => /^(?!.*(?:isolated|timeout)).*\.rea-[\d.]+\.json$/u.test(f))) for (const f of project(file).findings) for (const n of f.notes) notes.add(n);
  assert.ok(notes.size > 40, String(notes.size));
  for (const n of notes) {
    assert.notEqual(plainNote(n), n, `no plain words for: ${n}`);
    assert.doesNotMatch(plainNote(n), /undefined|NaN|heuristic|Studio|IPC|\b1 (?!of|have)|\(s\)/u, plainNote(n));
  }
  assert.equal(plainNote('Something new'), 'Something new');
});

it('has facts in plain words for every part of every kind of app', async () => {
  for (const file of ['tiny-electron.asar.rea-7.2.0.json', 'tiny-dotnet.rea-7.2.0.json', 'tiny-android.rea-7.2.0.json', 'tiny-native.rea-7.2.0.json', 'github-desktop-3.6.5.trimmed.rea-6.4.0.json', 'reaforweb-dev-landing.web-bundle.rea-6.4.0.json']) {
    const { p, parts } = await load(file);
    for (const part of parts.parts) for (const [label, value] of factsOf(part, p.target.appKind)) {
      assert.ok(label && value, `${file}: ${part.name}`);
      assert.doesNotMatch(value, /undefined|\[object|NaN/u, `${file}: ${part.name}: ${label}`);
    }
  }
});

it('writes a report in which the app’s text stays text', () => {
  const { ix, parts, anatomy } = tiny;
  const id = parts.parts[2].id;
  const records = { bookmarks: [{ id, note: '</pre><script>alert(1)</script>\n# not a heading' }, { id: 'gone', note: '' }], answers: [{ id: 'a', question: 'Why?', answer: `Because of [this](node:${id}).`, footnote: 'Llama', truncated: true }] };
  const sections = reportSections(ix, anatomy, 'Tiny <Notes>', records, null);
  const html = reportText(sections, 'html');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;/pre&gt;&lt;script&gt;'));
  const text = reportText(sections, 'md');
  assert.match(text, /^# App report\n\n## In short\n\n {4}Tiny <Notes> 1\.0\.0/u);
  assert.match(text, /^ {4}# not a heading$/mu);
  assert.match(text, /Because of this\./u);
  assert.match(text, /was cut short/u);
  assert.match(text, /doesn’t have \(gone\)/u);
});
