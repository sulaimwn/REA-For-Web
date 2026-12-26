// What has to be true of every map, whatever the app. Run on every committed analysis.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildAround, plainText, type Card, type Lane, type Row, type Sentence } from '../src/index.js';
import { draw, FIXTURES, type App } from './apps.js';

const cards = (lanes: Lane[]): Card[] => lanes.flatMap((l) => l.cards);
const rows = (lanes: Lane[]): Row[] => cards(lanes).flatMap((c) => c.rows);

function checkMap({ ix }: App, lanes: Lane[], wires: App['anatomy']['wires'], where: string) {
  const anchors = [...cards(lanes).map((c) => c.id), ...rows(lanes).map((r) => r.id)];
  assert.equal(new Set(anchors).size, anchors.length, `${where}: ${anchors.find((a, i) => anchors.indexOf(a) !== i)} is drawn twice`);
  const drawn = new Set(anchors);
  for (const x of [...cards(lanes), ...rows(lanes)]) {
    for (const id of x.ids) assert.ok(ix.byId.has(id), `${where}: ${x.id} stands for ${id}, which isn’t in the project`);
  }
  for (const c of cards(lanes)) {
    checkWords(c.title, `${where}: a card`);
    if (c.note) checkWords(c.note, `${where}: ${c.title}`);
  }
  for (const r of rows(lanes)) {
    assert.ok(r.label.trim(), `${where}: a row without a name`);
    assert.doesNotMatch(`${r.label} ${r.alone ?? ''} ${r.detail ?? ''}`, /undefined|\[object|NaN/u, `${where}: ${r.id}`);
  }
  assert.equal(new Set(wires.map((w) => w.id)).size, wires.length, `${where}: a line drawn twice`);
  for (const w of wires) {
    for (const end of [w.from, w.to, ...w.through]) assert.ok(drawn.has(end), `${where}: a line ends at ${end}, which isn’t drawn`);
    assert.notEqual(w.from, w.to, where);
  }
  return drawn;
}

/** Our own words: finished, in the right number, and free of leaked values. */
function checkWords(text: string, where: string) {
  assert.ok(text.trim(), `${where}: empty`);
  assert.doesNotMatch(text, /undefined|\[object|NaN|\bnull\b/u, `${where}: ${text}`);
  assert.doesNotMatch(text, /—|  | ,| \.(?![A-Za-z])/u, `${where}: ${text}`);
  // "one windows", "1 windows", "2 window", "no windows": the first three are mistakes.
  assert.doesNotMatch(text, /\b(?:one|1) (?:windows|pages|scripts|files|messages|packages|parts|screens|services|classes|types|methods|functions|permissions|web addresses|settings|functions)\b/iu, `${where}: ${text}`);
  assert.doesNotMatch(text, /\b(?:two|three|four|five|six|seven|eight|nine|\d\d) (?:window|page|script|message|package|part|screen|service|permission|web address)\b(?! add-on)/iu, `${where}: ${text}`);
}
function checkSentence({ ix }: App, s: Sentence, where: string, ends = true) {
  const text = plainText(s);
  checkWords(text, where);
  if (ends) assert.match(text, /[.?)]$/u, `${where}: ${text}`);
  for (const p of s) if (typeof p !== 'string') {
    assert.ok(p.text, `${where}: a name without text in: ${text}`);
    for (const id of p.ids) assert.ok(ix.byId.has(id), `${where}: “${p.text}” points at ${id}`);
  }
}

for (const file of FIXTURES) {
  describe(file, async () => {
    const app = await draw(file);
    const { ix, parts, anatomy } = app;

    it('draws every card, row and line once, and joins only what’s drawn', () => {
      const drawn = checkMap(app, anatomy.lanes, anatomy.wires, file);
      for (const [id, at] of anatomy.places) {
        assert.ok(ix.byId.has(id));
        assert.ok(drawn.has(at), `${id} is placed at ${at}, which isn’t drawn`);
      }
      assert.ok(anatomy.lanes.length >= 3 && anatomy.lanes.length <= 5, `${anatomy.lanes.length} lanes`);
      for (const lane of anatomy.lanes) if (!lane.cards.length) assert.ok(lane.empty, `${lane.title} is empty and doesn’t say so`);
      assert.ok(cards(anatomy.lanes).length > 0, 'an empty map');
    });

    it('sums the app up in sentences that point at real parts', () => {
      assert.ok(anatomy.summary.length > 0);
      anatomy.summary.forEach((s, i) => checkSentence(app, s, `summary ${i + 1}`));
      const said = anatomy.summary.map(plainText);
      assert.equal(new Set(said).size, said.length, 'says something twice');
    });

    it('follows paths over places that are drawn', () => {
      const drawn = new Set([...cards(anatomy.lanes).map((c) => c.id), ...rows(anatomy.lanes).map((r) => r.id)]);
      assert.equal(new Set(anatomy.paths.map((p) => p.id)).size, anatomy.paths.length);
      for (const p of anatomy.paths) {
        assert.ok(p.title && p.steps.length > 0, p.id);
        for (const s of p.steps) {
          checkSentence(app, s.text, p.title, false);
          for (const at of [s.from, s.at]) if (at !== null) assert.ok(drawn.has(at), `${p.title}: a step at ${at}, which isn’t drawn`);
          for (const id of s.ids) assert.ok(ix.byId.has(id), `${p.title}: ${id}`);
        }
      }
    });

    it('explains what’s worth a look, and suggests questions', () => {
      assert.equal(new Set(anatomy.checks.map((c) => c.id)).size, anatomy.checks.length);
      for (const c of anatomy.checks) {
        checkWords(c.title, 'a check');
        checkSentence(app, c.text, c.title);
        assert.ok(c.ids.length > 0 && c.ids.every((id) => ix.byId.has(id)), c.title);
      }
      assert.ok(anatomy.questions.length > 0 && anatomy.questions.length <= 5);
      for (const q of anatomy.questions) assert.match(q, /\?$/u);
    });

    it('puts every node in one part, and names it', () => {
      assert.equal(parts.partOf.size, ix.byId.size);
      assert.equal(parts.parts.reduce((n, p) => n + p.nodes.length, 0), ix.byId.size);
      for (const p of parts.parts) assert.ok(p.name.trim() && p.type, p.id);
      for (const links of [...parts.outgoing.values(), ...parts.incoming.values()]) for (const l of links) {
        assert.ok(l.verb && l.passive && l.edges.length > 0);
        assert.notEqual(l.from, l.to);
      }
    });

    it('draws what’s around its busiest parts', () => {
      const busiest = [...parts.parts].sort((a, b) => (parts.outgoing.get(b.id)?.length ?? 0) + (parts.incoming.get(b.id)?.length ?? 0) - (parts.outgoing.get(a.id)?.length ?? 0) - (parts.incoming.get(a.id)?.length ?? 0));
      for (const part of [...busiest.slice(0, 5), ...busiest.slice(-2)]) {
        const around = buildAround(ix, parts, part);
        checkMap(app, around.lanes, around.wires, `around ${part.name}`);
      }
    });
  });
}
