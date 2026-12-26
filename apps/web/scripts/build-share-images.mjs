// Draws the picture a link to each example shows: the app's own map on the mat, its name and one line about it.
// They're plain files made before the site is built, so nothing is drawn per visit and the renderer stays out of the
// Worker. Run it after build-demo-projects.mjs, which empties the folder.
// Output: apps/web/public/projects/<slug>.png (gitignored).
import { readFileSync, writeFileSync } from 'node:fs';
import { ImageResponse } from 'next/og.js';
import { createElement as h } from 'react';
import { thumbOf } from '../lib/preview.ts';

const projects = new URL('../public/projects/', import.meta.url);
const read = (file) => JSON.parse(readFileSync(new URL(file, projects), 'utf8'));
// The renderer can read neither the site's WOFF2 files nor a variable font. These are two fixed weights cut from
// @fontsource-variable/sofia-sans, under the same license (fonts/LICENSE).
const fonts = [400, 750].map((weight) => ({ name: 'Sofia Sans', weight, data: readFileSync(new URL(`fonts/sofia-sans-${weight}.ttf`, import.meta.url)) }));

const WHAT = { electron: 'An Electron app', javascript: 'A JavaScript app', dotnet: 'A .NET program', native: 'A native program', android: 'An Android app', web: 'A website' };
/** Where the map goes on the card. */
const MAP = { x: 66, y: 268, w: 1068, h: 322 };
/** The margin `thumbOf` keeps on every side of its drawing. */
const PAD = 14;

/** The thumbnail's boxes and lines at the largest scale that fits. A map too tall for all of them is squeezed. */
function fit(lanes, wires) {
  for (const scale of [3.4, 3.1, 2.8, 2.5, 2.2]) {
    const thumb = thumbOf(lanes, wires, MAP.w / scale + 2 * PAD, Infinity);
    if (thumb.boxes.every((b) => (b.y + b.h - PAD) * scale <= MAP.h)) return { ...thumb, scale };
  }
  return { ...thumbOf(lanes, wires, MAP.w / 2.2 + 2 * PAD, MAP.h / 2.2 + 2 * PAD), scale: 2.2 };
}

function grid(step) {
  let d = '';
  for (let x = 18; x < 1200; x += step) d += `M${x} 0V630`;
  for (let y = 18; y < 630; y += step) d += `M0 ${y}H1200`;
  return d;
}

/** The mat with its print, the wires and the paper labels. Words go on top, as text. */
function drawing(cards, lines, scale) {
  const wires = lines.map((l) => `<path d="${l.d}" stroke="${l.message ? '#ffdf4f' : '#9fd2c0'}" stroke-width="${(l.message ? 3.4 : 2.2) / scale}"/>`);
  const paper = cards.map((c) => {
    const rows = Array.from({ length: c.rows }, (_, i) => `<rect x="${c.x + 13}" y="${c.y + c.head + c.pitch * (i + 0.1)}" width="${(c.w - 26) * (0.45 + ((i * 37 + c.x) % 40) / 100)}" height="${Math.min(6, c.pitch * 0.42)}" rx="1.5" fill="#8fa49a"/>`);
    return `<rect x="${c.x}" y="${c.y + 2.5}" width="${c.w}" height="${c.h}" rx="4" fill="#0f4337"/><rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="4" fill="${c.quiet ? '#a3c2b8' : '#fff'}"/>${rows.join('')}`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#17594a"/>
    <g fill="none" stroke="#f5efb2"><path d="${grid(24)}" stroke-opacity="0.05"/><path d="${grid(120)}" stroke-opacity="0.1"/><rect x="18" y="18" width="1164" height="594" stroke-width="1.5" stroke-opacity="0.4"/></g>
    <g fill="none" transform="translate(${MAP.x - PAD * scale} ${MAP.y - PAD * scale}) scale(${scale})">${wires.join('')}</g>${paper.join('')}</svg>`;
}

/** The logo and the site's name, as another paper label. */
const NAME = h('div', { style: { position: 'absolute', right: MAP.x, top: 54, display: 'flex', alignItems: 'center', gap: 14, padding: '10px 18px 10px 12px', background: '#fff', borderRadius: 6, fontSize: 30, fontWeight: 750, color: '#0f1f19' } },
  h('img', { width: 40, height: 40, src: `data:image/svg+xml;base64,${readFileSync(new URL('../public/icon.svg', import.meta.url)).toString('base64')}` }), 'REA for Web');

function card({ title, appKind }, preview) {
  const lanes = preview.lanes.filter((l) => l.cards.length);
  const { boxes, lines, scale } = fit(lanes, preview.wires);
  const across = (v) => MAP.x + (v - PAD) * scale;
  const down = (v) => MAP.y + (v - PAD) * scale;
  // One size for the names in a lane, small enough for its longest. A letter is about 0.53 of its size wide.
  const names = lanes.flatMap((l) => l.cards.map((c) => ({ name: c.title, longest: Math.max(...l.cards.map((x) => x.title.length)) })));
  const cards = boxes.map((b, i) => {
    const tall = b.h * scale;
    // The share of a card its name gets, as in thumbOf. Without rows it's the whole card.
    const head = b.rows ? tall * 9 / (9 + 3.6 * b.rows) : tall;
    const wide = b.w * scale;
    const size = Math.min(23, head * 0.78, Math.max(14, (wide - 26) / (names[i].longest * 0.53)));
    return { ...b, name: names[i].name, x: across(b.x), y: down(b.y), w: wide, h: tall, head, pitch: b.rows ? (tall - head) / b.rows : 0, size };
  });
  const starts = [...new Set(cards.map((c) => c.x))];
  const at = (left, top, style) => ({ style: { position: 'absolute', left, top, whiteSpace: 'nowrap', ...style } });
  const size = Math.min(92, 1640 / title.length);
  return h('div', { style: { width: '100%', height: '100%', display: 'flex', position: 'relative', fontFamily: 'Sofia Sans' } },
    h('img', { width: 1200, height: 630, src: `data:image/svg+xml;base64,${Buffer.from(drawing(cards, lines, scale)).toString('base64')}` }),
    h('div', at(MAP.x, 134 - size * 1.02, { fontSize: size, fontWeight: 750, letterSpacing: '-0.012em', lineHeight: 1.08, color: '#fff' }), title),
    h('div', at(MAP.x, 146, { fontSize: 36, color: '#cde3d8' }), `${WHAT[appKind]}, taken apart: its parts, and what talks to what`),
    NAME,
    ...lanes.map((l, i) => h('div', at(starts[i], MAP.y - 42, { fontSize: 27, fontWeight: 750, color: '#f5efb2' }), l.title)),
    // Names too small to read would only be dirt on the label.
    ...cards.filter((c) => c.size >= 11).map((c) => h('div', at(c.x + 13, c.y + (c.head - c.size * 1.3) / 2 + (c.rows ? 1 : 0), { width: c.w - 22, overflow: 'hidden', textOverflow: 'ellipsis', fontSize: c.size, fontWeight: 750, lineHeight: 1.3, color: '#0f1f19' }), c.name)));
}

const demos = read('index.json');
for (const demo of demos) {
  const image = new ImageResponse(card(demo, read(`${demo.slug}.preview.json`)), { width: 1200, height: 630, fonts });
  writeFileSync(new URL(`${demo.slug}.png`, projects), Buffer.from(await image.arrayBuffer()));
}
console.log(`share images: ${demos.length} drawn`);
