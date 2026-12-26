// Questions the map answers by itself. Each answer has to hold up against the project it came from.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { citedNodeIds } from '../src/answer.js';
import { directAnswer } from '../src/direct.js';
import { indexApp, type AppIndex } from '../src/tools.js';
import { app } from './apps.js';

let tiny: AppIndex;
const others: AppIndex[] = [];
before(async () => {
  tiny = await app('tiny-electron.asar.rea-7.2.0.json');
  for (const file of ['github-desktop-3.6.5.trimmed.rea-6.4.0.json', 'binaryeye-1.75.5.rea-6.4.0.json', 'tiny-dotnet.rea-7.2.0.json', 'jq-1.8.2-windows.rea-6.4.0.json']) others.push(await app(file));
});

describe('the suggested questions', () => {
  it('get answers that only link real parts and leave nothing undefined', () => {
    let answered = 0;
    for (const a of [tiny, ...others]) for (const question of a.anatomy.questions) {
      const answer = directAnswer(a, question);
      if (answer === null) continue; // goes to the model
      answered++;
      assert.doesNotMatch(answer, /undefined|null|NaN|\[object/u, question);
      const links = [...answer.matchAll(/\]\(node:([^)]+)\)/gu)].map((m) => m[1]!);
      assert.ok(links.length > 0, question);
      for (const id of links) assert.ok(a.ix.byId.has(id), `${question} links ${id}`);
      assert.ok(citedNodeIds(answer, a.ix).length > 0);
    }
    assert.ok(answered >= 10, `${answered} answered`);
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
