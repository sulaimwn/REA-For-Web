// What the upload and waiting pages say.
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { doing, failureWords, queueWords } from '../lib/job-words.ts';
import { megabytes, timeLeft } from '../lib/sizes.ts';
import { askLimits, limitWords } from '../lib/upload-limits.ts';
import { mayUpload, sharingHeaders } from '../lib/upload-sharing.ts';

describe('what the analysis is doing', () => {
  // The lines the worker and REA really write (T085 audit), with what a visitor reads.
  const cases = [
    ['analyze_javascript_application', 'Inventorying and parsing application artifacts', 'Listing the app’s files'],
    ['parse_javascript_sources', 'Processing 276 selected application files', 'Reading the code'],
    ['parse_javascript_source', 'Parsing and projecting main.js (2/276)', 'Reading the code', [2, 276, 'file 2 of 276']],
    ['process_javascript_artifact_metadata', 'Processing metadata for package.json (1/276)', 'Reading the code', [1, 276, 'file 1 of 276']],
    ['javascript_worker_parse', 'JavaScript worker parse: main.js', null],
    ['build_electron_application_graph', 'Constructing application and Electron boundary relationships', 'Working out how the parts connect'],
    ['hash_javascript_application_evidence', 'Hashing the complete application analysis Evidence', 'Checking the evidence and saving the map'],
    ['inspect', 'Reading the program\'s headers', 'Finding out what kind of program this is'],
    ['managed', 'Reading .NET metadata: types, methods, calls and native imports', 'Reading its classes, methods and calls'],
    ['native', 'Native program: Ghidra is importing and analyzing it', 'Taking the machine code apart. This is the longest step'],
    ['native', 'call graph: 200/1667 functions', 'Following which function calls which', [200, 1667, '200 of 1,667']],
    ['android', 'JADX is decompiling the app', 'Turning the app back into readable code'],
    ['android', 'decompiling methods of 500 classes', 'Reading the code of 500 classes. This is the longest step'],
    ['android', 'A method body is unavailable; preserving a partial map with an explicit gap', null],
    ['android', 'tracing references between classes', 'Following which class uses which'],
    ['something_new', 'Doing a new thing…', 'Doing a new thing'],
  ];
  for (const [phase, message, words, count] of cases) {
    it(message, () => {
      const now = doing({ phase, message });
      assert.equal(now?.words ?? null, words);
      assert.deepEqual(now?.count ? [now.done, now.of, now.count] : [], count ?? []);
    });
  }
  it('says nothing about nothing', () => assert.equal(doing(undefined), null));
});

it('says how long the line is', () => {
  assert.match(queueWords(undefined), /may be one ahead/u);
  assert.match(queueWords(0), /next/u);
  assert.match(queueWords(1), /^One app is ahead/u);
  assert.match(queueWords(3), /^3 apps are ahead/u);
});

describe('why an analysis stopped', () => {
  it('is said for every code, and never shows one', () => {
    for (const errorCode of ['timeout', 'invalid_input', 'input_limit_exceeded', 'output_limit_exceeded', 'out_of_memory', 'analysis_failed', 'upload_expired', 'storage_unavailable', 'progress_unavailable', 'server', 'a_code_from_later']) {
      const { heading, text } = failureWords({ errorCode, error: 'raw' });
      assert.ok(heading && text);
      assert.doesNotMatch(`${heading} ${text}`, /_|raw|undefined/u);
    }
  });
  it('is worked out from the text of servers that don’t send codes yet', () => {
    const heading = (error) => failureWords({ error }).heading;
    assert.equal(heading('Analysis failed (invalid_input).'), 'We couldn’t read this file');
    assert.equal(heading('This app is larger than this server accepts: too many files.'), 'This app is too big');
    assert.equal(heading('This app needed more memory than one analysis is allowed.'), 'This app needs more memory');
    assert.equal(heading('This app’s map came out larger than the result limit.'), 'This map got too big');
    assert.equal(heading('Analysis failed (docker_failed).'), 'Something broke on our side');
    assert.equal(heading('job stalled more than allowable limit'), 'Something broke on our side');
  });
});

it('says sizes and times the way a person would', () => {
  assert.deepEqual([500, 700_000, 5_400_000, 300_000_000].map(megabytes), ['1 KB', '684 KB', '5.1 MB', '286 MB']);
  assert.equal(timeLeft(1, 100, 1000), null, 'too early to say');
  assert.equal(timeLeft(50, 100, 5_000), 'a few seconds left');
  assert.equal(timeLeft(10, 100, 5_000), 'about 50 seconds left');
  assert.equal(timeLeft(10, 100, 60_000), 'about 9 minutes left');
});

describe('how many uploads are left', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });
  const ask = (answer) => { globalThis.fetch = async () => { if (answer instanceof Error) throw answer; return answer; }; return askLimits('https://uploads.example', new AbortController().signal); };

  it('is read carefully: a server that doesn’t answer in our terms can’t take uploads from here', async () => {
    assert.deepEqual(await ask(Response.json({ perDay: 3, left: 2, siteKey: null })), { perDay: 3, left: 2, siteKey: null });
    assert.deepEqual(await ask(Response.json({ perDay: 3, left: 0, by: 'month', siteKey: null })), { perDay: 3, left: 0, by: 'month', siteKey: null });
    assert.deepEqual(await ask(Response.json({ perDay: 'many', left: Infinity, by: 'magic', siteKey: 5 })), { perDay: null, left: null, siteKey: null });
    assert.equal(await ask(Response.json({}, { status: 405 })), null);
    assert.equal(await ask(new Response('<html>')), null);
    assert.equal(await ask(new TypeError('Failed to fetch')), null, 'what the browser says when the server shares nothing');
  });
  it('is said in words', () => {
    assert.equal(limitWords({ perDay: null, left: null, siteKey: null }), null);
    assert.match(limitWords({ perDay: 3, left: 3, siteKey: null }), /3 uploads a day, and none are used yet/u);
    assert.match(limitWords({ perDay: 3, left: 1, siteKey: null }), /one is left/u);
    assert.match(limitWords({ perDay: 3, left: 0, siteKey: null }), /No uploads are left for now\..*At \d+:00.* the day starts over\.$/u);
    assert.match(limitWords({ perDay: 3, left: 0, by: 'network', siteKey: null }), /on this network today\..*the day starts over\.$/u);
    assert.match(limitWords({ perDay: 3, left: 0, by: 'hour', siteKey: null }), /in one hour\. Try again a little later\.$/u);
    assert.match(limitWords({ perDay: 3, left: 0, by: 'site', siteKey: null }), /^The site has taken all the uploads it can today\./u);
    const month = limitWords({ perDay: 3, left: 0, by: 'month', siteKey: null });
    assert.match(month, /this month/u);
    assert.doesNotMatch(month, /the day starts over|network/u, 'tomorrow would not help');
    assert.match(limitWords({ perDay: 3, left: 1, by: 'site', siteKey: null }), /^The site can take one more upload today\./u);
  });
});

it('lets the main site use the public upload server, and nobody else', () => {
  const open = { origin: 'https://uploads.reaforweb.com', publicUploads: true };
  const own = { origin: 'http://localhost:3000' };
  assert.equal(mayUpload('https://reaforweb.com', open), true);
  assert.equal(mayUpload('https://uploads.reaforweb.com', open), true);
  assert.equal(mayUpload('http://localhost:3000', own), true);
  for (const origin of [null, 'null', 'https://evil.example', 'http://reaforweb.com', 'https://reaforweb.com.evil.example', 'https://www.reaforweb.com']) {
    assert.equal(mayUpload(origin, open), false, String(origin));
    assert.deepEqual(sharingHeaders(origin, open), {}, String(origin));
  }
  assert.equal(mayUpload('https://reaforweb.com', own), false, 'a private server stays private');
  const headers = sharingHeaders('https://reaforweb.com', open);
  assert.equal(headers['Access-Control-Allow-Origin'], 'https://reaforweb.com');
  assert.ok(!('Access-Control-Allow-Credentials' in headers));
  assert.deepEqual(sharingHeaders('https://uploads.reaforweb.com', open), {}, 'its own pages need no permission');
});
