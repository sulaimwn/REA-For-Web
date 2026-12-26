// The explorer's own reasoning: links that hold a view, what lights up, search, repeated notes and reports.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';
import { buildAnatomy, buildParts, idCodec, indexProject, prepareAnatomy } from '@rea-studio/anatomy';
import { toStudioProject } from '@rea-studio/rea-adapter';
import { factsOf } from '../lib/facts.ts';
import { findParts, indexParts, listable } from '../lib/find.ts';
import { groupNotes, reasonWords } from '../lib/notes.ts';
import { reportSections, reportText } from '../lib/report.ts';
import { hopsOf, light, lightFrom, lightPath, spots } from '../lib/trace.ts';
import { MAX_CITES, searchFromView, START, viewFromSearch } from '../lib/view.ts';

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
    assert.deepEqual([...lit.anchors].sort(), [...new Set(spots(save))].sort());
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
    assert.ok(lit.anchors.has(wire.from) && lit.anchors.has(wire.to) && lit.wires.has(wire.id));
    for (const id of lit.wires) { const w = wires.find((x) => x.id === id); assert.ok(lit.anchors.has(w.from) || lit.anchors.has(w.to) || w.through.some((t) => lit.anchors.has(t))); }
  });
  it('for an answer is what it cites, joined up where a line runs between two of them', () => {
    const { lanes, wires } = tiny.anatomy;
    const wire = wires[0];
    assert.ok(light([wire.from, wire.to], lanes, wires).wires.has(wire.id));
    assert.equal(light([wire.from], lanes, wires).wires.size, 0);
  });
});

describe('finding a part', () => {
  it('puts exact names first and keeps every match reachable', () => {
    const index = indexParts(listable(tiny.parts));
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
