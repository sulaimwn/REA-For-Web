// Is the live site whole? Looks at it from outside, the way a visitor, a search engine and the upload server do.
// No browser and no dependencies: about 100 small requests, one at a time, none of which reach an AI model.
// usage: node scripts/check-live.mjs [address, https://reaforweb.com unless given]
import { readFileSync } from 'node:fs';
import nextConfig from '../apps/web/next.config.ts';

const MAIN = 'https://reaforweb.com';
const site = new URL(process.argv[2] ?? MAIN).origin;
const EXAMPLE = '/explore/tiny-electron';

const get = (url, init) => fetch(new URL(url, site), { redirect: 'manual', signal: AbortSignal.timeout(20_000), ...init, headers: { 'user-agent': 'rea-check-live', ...init?.headers } });
const must = (ok, problem) => { if (!ok) throw new Error(problem); };
const checks = [];
const check = (name, run) => checks.push({ name, run });

/** A page's HTML, asked for once. */
const pages = new Map();
async function page(path) {
  if (!pages.has(path)) {
    const answer = await get(path);
    must(answer.status === 200, `${path} answers ${answer.status}`);
    pages.set(path, await answer.text());
  }
  return pages.get(path);
}
const attribute = (html, tag) => new RegExp(`<${tag}="([^"]*)"`, 'u').exec(html)?.[1];
const same = (a, b) => a?.replace(/\/$/u, '') === b.replace(/\/$/u, '');
/** The addresses in the sitemap. */
const listed = async () => [...(await (await get('/sitemap.xml')).text()).matchAll(/<loc>([^<]+)<\/loc>/gu)].map((m) => m[1]);

const seen = new Set();
for (const path of ['/', '/open', '/upload', '/explore/github-desktop', EXAMPLE]) {
  check(`${path} loads, with every script and style it names`, async () => {
    const html = await page(path);
    must(html.match(/<h1[\s>]/gu)?.length === 1 && html.match(/<main[\s>]/gu)?.length === 1, 'needs exactly one h1 and one main');
    // How React marks a place that a script fills in later. A Suspense boundary around a big page hides all of it.
    must(!html.includes('<template id="B:'), 'hides some of itself until a script has run');
    const files = [...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/gu)].map((m) => m[1]);
    must(files.length > 0, 'names no scripts or styles');
    for (const file of files) {
      if (seen.has(file)) continue;
      const answer = await get(file, { method: 'HEAD' });
      must(answer.status === 200, `${file} answers ${answer.status}`);
      seen.add(file);
    }
  });
}

check('an example shows its map without running scripts', async () => {
  // Next also writes the map's words into the page's scripts, whether the map was drawn or not.
  // Names are full of tags that say where they may wrap.
  const words = (await page(EXAMPLE)).replace(/<script[\s>].*?<\/script>/gsu, '').replace(/<[^>]+>/gu, '');
  for (const part of ['Main process', 'notes:save', 'index.html', 'window.notesApi']) must(words.includes(part), `“${part}” isn’t in the page`);
});

check('every example has its data', async () => {
  // Without it a page still loads, and then says that the details behind the map didn’t.
  const examples = (await listed()).map((a) => new URL(a).pathname).filter((p) => p.startsWith('/explore/'));
  must(examples.length > 0, 'the sitemap lists no examples');
  for (const path of examples) {
    const file = `${path.replace('/explore/', '/projects/')}.json`;
    const { status, headers } = await get(file, { method: 'HEAD' });
    must(status === 200 && headers.get('content-type')?.startsWith('application/json'), `${file} answers ${status}, as ${headers.get('content-type')}`);
  }
});

check('an example says what an update changed', async () => {
  for (const file of ['changes', 'lines']) {
    const { status, headers } = await get(`/projects/github-desktop.${file}.json`, { method: 'HEAD' });
    must(status === 200 && headers.get('content-type')?.startsWith('application/json'), `the ${file} answer ${status}, as ${headers.get('content-type')}`);
  }
});

check('the thread that reads apps in the browser can’t reach the network', async () => {
  // The script that starts it only comes once the page is at rest, so the page's own scripts are where the search begins.
  const scripts = new Set();
  const note = (text) => { for (const [, name] of text.matchAll(/static\/chunks\/([\w.~-]+\.js)/gu)) if (scripts.size < 200) scripts.add(name); };
  note(await (await get('/open')).text());
  for (const script of scripts) {
    const text = await (await get(`/_next/static/chunks/${script}`)).text();
    const name = /turbopack-worker-[\w.-]+\.js/u.exec(text)?.[0];
    note(text);
    if (!name) continue;
    const { status, headers } = await get(`/_next/static/chunks/${name}`, { method: 'HEAD' });
    const policy = headers.get('content-security-policy');
    return must(status === 200 && policy === "default-src 'none'; script-src 'self'", `${name} answers ${status}, with the policy ${policy}`);
  }
  must(false, `none of ${scripts.size} scripts starts it`);
});
check('pages send the headers in next.config.ts', async () => {
  const { headers } = await get('/');
  for (const { key, value } of nextConfig.headers()[0].headers) {
    // Cloudflare’s own HTTPS setting may ask for longer than ours does.
    const ok = key === 'Strict-Transport-Security' ? Number(/max-age=(\d+)/u.exec(headers.get(key))?.[1]) >= 31536000 : headers.get(key) === value;
    must(ok, headers.has(key) ? `${key} is ${headers.get(key)}` : `no ${key}`);
  }
  must(!headers.has('x-powered-by'), 'x-powered-by says what the site runs on');
});

check('the upload page may talk to its upload server', async () => {
  const server = /\\"api\\":\\"(https:[^\\"]+)\\"/u.exec(await page('/upload'))?.[1];
  must(server, 'the page names no upload server, so uploads are closed');
  const policy = (await get('/upload')).headers.get('content-security-policy') ?? '';
  must(/connect-src [^;]*/u.exec(policy)?.[0].split(' ').includes(`${server}/api/`), `connect-src leaves out ${server}`);
});

for (const [path, type, age] of [[`/projects/${EXAMPLE.split('/').pop()}.json`, 'application/json', 300], ['/og-image.png', 'image/png', 86400], ['/favicon.ico', 'image/', 86400], ['/icon.svg', 'image/svg+xml', 86400], ['/apple-touch-icon.png', 'image/png', 86400]]) {
  // Only files that Cloudflare serves by itself get these headers. Anything else runs the site for every request.
  check(`${path} is served without running the site`, async () => {
    const { status, headers } = await get(path, { method: 'HEAD' });
    must(status === 200, `answers ${status}`);
    must(headers.get('content-type')?.startsWith(type), `is sent as ${headers.get('content-type')}`);
    must(headers.get('cache-control')?.includes(`max-age=${age}`), `cache-control is ${headers.get('cache-control')}`);
    must(headers.get('x-content-type-options') === 'nosniff', 'no nosniff');
  });
}

check('robots.txt and the sitemap lead to pages that describe themselves', async () => {
  const robots = await (await get('/robots.txt')).text();
  must(robots.includes(`Sitemap: ${MAIN}/sitemap.xml`), 'robots.txt has no Sitemap line');
  must(!/^disallow: \/jobs/imu.test(robots), 'robots.txt hides /jobs/, so search engines can’t read its noindex');
  const addresses = await listed();
  must(addresses.length >= 14, `the sitemap lists ${addresses.length} pages`);
  const titles = new Set();
  for (const address of addresses) {
    const { pathname } = new URL(address);
    const html = await page(pathname);
    must(same(attribute(html, 'link rel="canonical" href'), address), `${pathname} says its address is ${attribute(html, 'link rel="canonical" href')}`);
    must(!/<meta name="robots" content="[^"]*noindex/u.test(html), `${pathname} is listed but asks not to be`);
    const words = attribute(html, 'meta name="description" content') ?? '';
    must(words.length > 40 && words.length < 200, `${pathname} describes itself in ${words.length} characters`);
    const title = /<title>([^<]+)<\/title>/u.exec(html)?.[1];
    must(title && !titles.has(title), `${pathname} has the title of another page: ${title}`);
    titles.add(title);
    const image = attribute(html, 'meta property="og:image" content') ?? '';
    must(pathname.startsWith('/explore/') ? image.endsWith(`${pathname.replace('/explore/', '/projects/')}.png`) : image, `${pathname} shows ${image || 'no picture'} in link previews`);
    const picture = await get(new URL(image).pathname, { method: 'HEAD' });
    must(picture.status === 200 && picture.headers.get('content-type') === 'image/png', `${image} answers ${picture.status}`);
  }
});

check('the front page says what it is in structured data', async () => {
  const data = /<script type="application\/ld\+json">(.+?)<\/script>/su.exec(await page('/'))?.[1];
  must(data, 'no application/ld+json');
  must(JSON.stringify(JSON.parse(data)).includes(`"url":"${MAIN}/"`), 'it doesn’t name the site’s address');
});

check('a missing page is a 404 with a way back', async () => {
  const answer = await get('/no-such-page');
  must(answer.status === 404, `answers ${answer.status}`);
  const html = await answer.text();
  must(html.includes('href="/"'), 'no link to the front page');
  must(!html.includes('rel="canonical"'), 'it claims to be another page');
});

check('results stay out of search engines', async () => {
  const answer = await get('/jobs/00000000-0000-4000-8000-000000000000');
  must(answer.status === 200, `answers ${answer.status}`);
  must(answer.headers.get('x-robots-tag') === 'noindex' && /<meta name="robots" content="[^"]*noindex/u.test(await answer.text()), 'no noindex');
});

check('the upload server’s pages may ask free questions here', async () => {
  // The browser’s own question before such a request. It never reaches the model.
  const origin = 'https://uploads.reaforweb.com';
  const answer = await get('/api/ask/free', { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
  must(answer.status === 204 && answer.headers.get('access-control-allow-origin') === origin, `answers ${answer.status}, for ${answer.headers.get('access-control-allow-origin')}`);
});

check('assistants can connect to /api/mcp', async () => {
  const answer = await get('/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  must(answer.status === 200, `answers ${answer.status}`);
  must((await answer.json()).result?.tools?.length > 0, 'offers no tools');
});

if (site === MAIN) {
  // The binding to the model exists only on Cloudflare, and a deploy works without it.
  const free = /^\s*"ai":/mu.test(readFileSync(new URL('../apps/web/wrangler.jsonc', import.meta.url), 'utf8'));
  check(`free questions are switched ${free ? 'on' : 'off'}, as in wrangler.jsonc`, async () => {
    // An empty conversation is turned away before it gets to the model: 400 when there is one, 503 when there isn’t.
    const answer = await get('/api/ask/free', { method: 'POST', headers: { origin: MAIN, 'content-type': 'application/json' }, body: '{}' });
    must(answer.status === (free ? 400 : 503), `answers ${answer.status}`);
  });
  for (const from of ['http://reaforweb.com', 'https://www.reaforweb.com', 'http://www.reaforweb.com']) {
    check(`${from} leads to ${MAIN}`, async () => {
      const answer = await get(`${from}/explore/jq?node=x`);
      must([301, 308].includes(answer.status), `answers ${answer.status}`);
      // Cloudflare's own redirect to HTTPS keeps www for one more step.
      const to = answer.headers.get('location');
      must(to === `${MAIN}/explore/jq?node=x` || to === `${from.replace('http:', 'https:')}/explore/jq?node=x`, `goes to ${to}`);
    });
  }
}

let failed = 0;
for (const { name, run } of checks) {
  let problem;
  // A new version reaches all of Cloudflare within seconds, not at once. So after a deploy, look again before saying so.
  for (let left = process.env.CI ? 3 : 0; ; left--) {
    try {
      await run();
      problem = undefined;
    } catch (error) {
      problem = error.message;
      pages.clear();
    }
    if (!problem || left === 0) break;
    await new Promise((done) => setTimeout(done, 5000));
  }
  if (problem) failed++;
  console.log(`${problem ? 'FAIL' : ' ok '} ${name}${problem ? `: ${problem}` : ''}`);
}
console.log(`${checks.length - failed} of ${checks.length} passed`);
process.exitCode = failed ? 1 : 0;
