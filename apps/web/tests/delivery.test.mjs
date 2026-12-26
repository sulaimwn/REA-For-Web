// What the site sends around its pages: security headers, redirects, and what search engines and link previews read.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { FREE_ASK_SERVICE_ORIGIN } from '../lib/free-ask-transport.ts';
import { pageMetadata, shorten } from '../lib/site.ts';
import config from '../next.config.ts';

const require = createRequire(import.meta.url);
const policy = Object.fromEntries(config.headers()[0].headers.find((h) => h.key === 'Content-Security-Policy').value.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));

test('pages may talk to every server the site uses, and to no other', () => {
  const uploads = /"REA_UPLOAD_ORIGIN":\s*"([^"]+)"/u.exec(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))[1];
  assert.deepEqual(new Set(policy['connect-src']), new Set(["'self'", 'https://api.anthropic.com/v1/messages', `${uploads}/api/`, `${FREE_ASK_SERVICE_ORIGIN}/api/ask/free`]));
  assert.ok(!policy['script-src'].includes("'unsafe-eval'"), 'only next dev needs eval');
});

test('http and www lead to the one address, and nothing else does', () => {
  const { matchHas } = require('next/dist/shared/lib/router/utils/prepare-destination.js');
  const leads = (host, headers = {}) => config.redirects().some((r) => matchHas({ headers: { host, ...headers } }, {}, r.has));
  assert.ok(leads('www.reaforweb.com', { 'x-forwarded-proto': 'https' }));
  assert.ok(leads('reaforweb.com', { 'x-forwarded-proto': 'http' }));
  assert.ok(leads('reaforweb.com', { 'cf-visitor': '{"scheme":"http"}' }));
  assert.ok(!leads('reaforweb.com', { 'x-forwarded-proto': 'https', 'cf-visitor': '{"scheme":"https"}' }), 'or every page would loop');
  for (const host of ['localhost:3000', '127.0.0.1:3217', 'uploads.reaforweb.com', 'reaforweb.com.elsewhere.example']) assert.ok(!leads(host, { 'x-forwarded-proto': 'http' }), host);
});

test('no static file gets Cache-Control from two rules, because Cloudflare would join them', () => {
  const rules = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8').split(/\r?\n(?=\/)/u).filter((r) => r.startsWith('/'));
  const caching = rules.filter((r) => /cache-control:/iu.test(r)).map((r) => new RegExp(`^${r.split(/\r?\n/u)[0].trim().replace(/[.]/gu, '\\.').replace('*', '.*')}$`, 'u'));
  for (const file of ['/_next/static/chunks/a.js', '/_next/static/media/a.png', '/projects/jq.json', '/projects/jq.png', '/og-image.png', '/favicon.ico', '/icon.svg', '/apple-touch-icon.png']) assert.equal(caching.filter((r) => r.test(file)).length, 1, file);
});

test('descriptions end at a sentence or a word', () => {
  assert.equal(shorten('Short enough.'), 'Short enough.');
  const long = `${'It keeps whole sentences when they fill the room, like this one does here. '.repeat(2)}And this one doesn’t fit any more.`;
  assert.match(shorten(long), /does here\.$/u);
  const words = shorten(`One sentence that never ends ${'and goes on, '.repeat(20)}`);
  assert.match(words, /(?:and|goes|on)…$/u);
  for (const s of [shorten(long), words]) assert.ok(s.length <= 155, `${s.length}`);
});

test('each page has its own address and picture, and hidden pages claim none', () => {
  const example = pageMetadata({ title: 'How jq for Windows is put together | REA for Web', path: '/explore/jq' });
  assert.equal(example.alternates.canonical, '/explore/jq');
  assert.equal(example.openGraph.images[0].url, '/projects/jq.png');
  assert.match(example.openGraph.images[0].alt, /^How jq for Windows is put together: /u);
  assert.equal(pageMetadata({ title: 'Open', path: '/open' }).twitter.images[0].url, '/og-image.png');
  const hidden = pageMetadata({ title: 'Your app | REA for Web', index: false });
  assert.deepEqual([hidden.alternates, hidden.robots], [{}, { index: false }], 'an empty object, or it inherits the front page’s address');
});
