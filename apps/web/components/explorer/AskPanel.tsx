'use client';

// Ask about the open app, and keep asking. Free by default: an open model the site runs, limited per visitor and per
// day. The lookups run in this browser and only the conversation leaves it. With the visitor's own key, Claude
// answers instead, straight from this browser to Anthropic. Nothing about someone's own app leaves before they say so.
import type { Anatomy, PartIndex, ProjectIndex } from '@rea-studio/anatomy';
import type { Comparison } from '@rea-studio/anatomy/compare';
import { settle } from '@rea-studio/ask/answer';
import { describeAskError } from '@rea-studio/ask/errors';
import { asksWhatChanged, FREE_ASK_MODEL_LABEL, FreeAskUnavailableError, FreeConversation, FROM_THE_MAP } from '@rea-studio/ask/free';
import { ASK_MODELS, DEFAULT_ASK_MODEL, type AskModel } from '@rea-studio/ask/models';
import { citedNodeIds } from '@rea-studio/ask/answer';
import { askable } from '@rea-studio/ask/tools';
import type { AskAnswer } from '@rea-studio/ask/types';
import { useEffect, useMemo, useRef, useState } from 'react';
import { forgetKey, keepKey, keepModel, readKey, readModel } from '../../lib/ask-key';
import { createFreeChat } from '../../lib/free-ask-transport';
import { MAX_CITES } from '../../lib/view';
import { useSay } from '../Say';
import { boxOf, useKept } from '../useKept';
import type { Workspace } from '../useWorkspace';
import { Answer } from './Answer';

interface Turn {
  id: number;
  question: string;
  /** What's happening right now, while it runs. */
  doing: string | null;
  draft: string;
  answer: AskAnswer | null;
  by: string;
  error: { message: string; retry: boolean } | null;
}
type Service = 'free' | 'claude';

/** What was said so far, for each of the two that can answer, and where this app's names and code may go. Asked once for each. */
interface Talk {
  free: FreeConversation | null;
  /** With the key it was opened with. Another key needs another conversation. */
  claude: { key: string; talk: import('@rea-studio/ask/claude').ClaudeConversation } | null;
  allowed: Set<Service>;
  next: number;
  /** Asks whoever is there now. The conversation may be older than this panel. */
  maySend: (to: Service, signal: AbortSignal) => Promise<void>;
}

/** What an answer puts on the map: a path to follow, or parts to mark. */
export interface Marks { cites: string[]; path: string | null }

export interface AskProps {
  ix: ProjectIndex;
  parts: PartIndex;
  anatomy: Anatomy;
  title: string;
  workspace: Workspace;
  /** Someone's own app. The site's examples are public, so nobody is asked about those. */
  isPrivate: boolean;
  /** A question asked from elsewhere on the page; `n` tells repeats apart. */
  asked: { text: string; n: number } | null;
  /** The questions that the page answers by itself. */
  ready: readonly string[];
  /** The other version that's held against this one. Null while there's none. */
  changes: () => Promise<{ comparison: Comparison; open: 'before' | 'after' } | null>;
  /** What the map marks now, and whether it's in sight beside this panel. */
  marks: Marks;
  mapInSight: boolean;
  /** A question was put, so what an earlier answer marked can go. */
  onStart: () => void;
  /** `arrived`: the answer just came in, rather than the visitor asking to see it. */
  onMark: (marks: Marks, arrived?: boolean) => void;
  onNotes: () => void;
}

function doingWords(name: string, input: unknown, nameOf: (id: string) => string | null): string {
  const args = (input ?? {}) as Record<string, string>;
  const part = nameOf(args['id'] ?? '');
  switch (name) {
    case 'search_nodes': return args['query'] ? `Looking for “${args['query']}”` : 'Looking through the parts';
    case 'get_node': return part ? `Reading about ${part}` : 'Reading about a part';
    case 'get_neighbors': return part ? `Following what ${part} is joined to` : 'Following the links';
    case 'find_path': return 'Tracing a path between two parts';
    default: return 'Reading the summary';
  }
}

const changing = () => import('@rea-studio/ask/changes');
/** Everything that answers without a model, fetched ahead: it works without a connection. */
export const loadAnswers = changing;
/** After a release, a page that's still open can't load the parts it hasn't fetched yet. */
const OUTDATED = 'The site was updated since you opened this page. Reload it to ask Claude.';
const STOPPED = 'Stopped.';
const NOT_SENT = 'Nothing was sent.';
const WAITING = 'Waiting for the answer above';
const money = (usd: number) => `about $${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(2)}`;
const nameOfModel = (model: AskModel | 'free') => (model === 'free' ? FREE_ASK_MODEL_LABEL : ASK_MODELS.find((m) => m.id === model)!.label);
/** What the map can show of an answer. */
const marksOf = (a: AskAnswer): Marks => (a.path ? { cites: [], path: a.path } : { cites: a.cites.slice(0, MAX_CITES), path: null });
const sameMarks = (a: Marks, b: Marks) => a.path === b.path && a.cites.join(' ') === b.cites.join(' ');

export function AskPanel({ ix, parts, anatomy, title, workspace, isPrivate, asked, ready: readyMade, changes, marks, mapInSight, onStart, onMark, onNotes }: AskProps) {
  const app = useMemo(() => askable(ix, parts, anatomy, title), [ix, parts, anatomy, title]);
  // The conversation is about the map, and lasts as long as that is open. Into one of its files and back finds it again.
  const [turns, setTurns] = useKept<Turn[]>(ix.project, 'turns', () => []);
  const talk = boxOf<Talk>(ix.project, 'talk', () => ({ free: null, claude: null, allowed: new Set(), next: 1, maySend: () => Promise.reject(new Error(NOT_SENT)) })).value;
  const [draft, setDraft] = useKept(ix.project, 'question', () => '');
  const [key, setKey] = useState(readKey);
  const [model, showModel] = useState<AskModel | 'free'>(() => readModel(readKey() !== ''));
  const setModel = (m: AskModel | 'free') => { keepModel(m); showModel(m); };
  const [settings, setSettings] = useState(false);
  const running = useRef<AbortController | null>(null);
  /** `ready`: one of the ready-made questions, which the page answers by itself whoever is chosen for the rest. */
  const waiting = useRef<{ id: number; question: string; ready: boolean; isDeeper: boolean }[]>([]);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const last = useRef<HTMLDivElement>(null);
  const [consent, setConsent] = useState<{ to: Service; answer: (yes: boolean) => void } | null>(null);

  const change = (id: number, to: Partial<Turn> | ((t: Turn) => Partial<Turn>)) => setTurns((all) => all.map((t) => (t.id === id ? { ...t, ...(typeof to === 'function' ? to(t) : to) } : t)));

  /** Resolves when the visitor lets this app's names and code go there. Called right before anything is sent. */
  const maySend = (to: Service, signal: AbortSignal) => {
    if (!isPrivate || talk.allowed.has(to)) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const stop = () => { setConsent(null); reject(signal.reason as Error); };
      signal.addEventListener('abort', stop, { once: true });
      setConsent({ to, answer: (yes) => {
        signal.removeEventListener('abort', stop);
        setConsent(null);
        if (!yes) return reject(new Error(NOT_SENT));
        talk.allowed.add(to);
        resolve();
      } });
    });
  };

  talk.maySend = maySend;

  /** Puts a question in line. One is answered at a time. `isDeeper`: the map's own answer wasn't what was meant. */
  function ask(text: string, isDeeper = false, ready = !isDeeper && readyMade.includes(text)) {
    const question = text.trim();
    if (!question) return;
    setDraft('');
    const id = talk.next++;
    setTurns((all) => [...all, { id, question, doing: running.current ? WAITING : 'Thinking', draft: '', answer: null, by: '', error: null }]);
    waiting.current.push({ id, question, ready, isDeeper });
    void work();
  }

  async function work() {
    const now = running.current ? undefined : waiting.current.shift();
    if (!now) return;
    const { id, question, ready, isDeeper } = now;
    const abort = new AbortController();
    running.current = abort;
    setBusy(true);
    onStart();
    change(id, { doing: 'Thinking', by: nameOfModel(model) });
    const events = {
      signal: abort.signal,
      onLookup: (name: string, input: unknown) => change(id, { doing: doingWords(name, input, (x) => parts.partOf.get(x)?.name ?? null) }),
      onText: (delta: string) => change(id, (t) => ({ draft: t.draft + delta, doing: null })),
      onDiscard: () => change(id, { draft: '' }),
    };
    try {
      let answer: AskAnswer;
      if (!isDeeper && asksWhatChanged(question)) {
        // One map alone can't say. The comparison can, better than any model.
        const [{ changesAnswer, NOTHING_TO_COMPARE }, held] = await Promise.all([changing(), changes()]).catch(() => { throw new Error(OUTDATED); });
        abort.signal.throwIfAborted();
        const text = held ? changesAnswer(held.comparison, held.open, (x) => ix.byId.has(x)) : NOTHING_TO_COMPARE;
        talk.free?.remember(question, text);
        answer = { answer: text, cites: citedNodeIds(text, ix), lookups: 0, model: FROM_THE_MAP, truncated: false };
      } else if (model === 'free' || ready) {
        const chat = createFreeChat(location.origin);
        talk.free ??= new FreeConversation(app, async (request, signal) => { await talk.maySend('free', signal ?? new AbortController().signal); return chat(request, signal); });
        answer = await talk.free.ask(question, events, isDeeper);
      } else {
        await maySend('claude', abort.signal);
        // Only this needs Anthropic's client, so it loads with the first question to Claude.
        const { ClaudeConversation } = await import('@rea-studio/ask/claude').catch(() => { throw new Error(OUTDATED); });
        if (talk.claude?.key !== key || talk.claude.talk.isLong) talk.claude = { key, talk: new ClaudeConversation(app, key) };
        answer = await talk.claude.talk.ask(question, model, events);
      }
      change(id, { answer, doing: null, draft: '' });
      const found = marksOf(answer);
      if (found.path || found.cites.length) onMark(found, true);
    } catch (e) {
      if (abort.signal.aborted) change(id, { doing: null, draft: '', error: { message: STOPPED, retry: true } });
      else if (e instanceof FreeAskUnavailableError) {
        change(id, { doing: null, error: { message: e.message, retry: false } });
        if (!key) setSettings(true);
      } else {
        const said = e instanceof TypeError && model === 'free' ? { message: 'Couldn’t reach this site. Check your connection.', retry: true, showKeyForm: false }
          : e instanceof Error && (e.message === OUTDATED || e.message === NOT_SENT) ? { message: e.message, retry: e.message === NOT_SENT, showKeyForm: false } : describeAskError(e);
        change(id, { doing: null, draft: '', error: { message: said.message || STOPPED, retry: said.retry } });
        if (said.showKeyForm) setSettings(true);
      }
    } finally {
      if (running.current === abort) {
        running.current = null;
        setBusy(false);
        void latest.current.work();
      }
    }
  }

  const latest = useRef({ ask, work });
  latest.current = { ask, work };
  useEffect(() => {
    if (!asked) return;
    // A moment later, so that React's double run while developing asks once.
    const soon = setTimeout(() => latest.current.ask(asked.text));
    return () => clearTimeout(soon);
  }, [asked]);
  // Nothing goes on being asked behind somebody's back. What was cut off this way can be asked again.
  useEffect(() => () => {
    const ids = new Set(waiting.current.splice(0).map((w) => w.id));
    setTurns((all) => (ids.size ? all.map((t) => (ids.has(t.id) ? { ...t, doing: null, error: { message: STOPPED, retry: true } } : t)) : all));
    running.current?.abort();
  }, [setTurns]);
  useEffect(() => { last.current?.scrollIntoView({ block: 'nearest' }); }, [turns.length, consent]);

  /** Stops what's running, and whatever waits behind it. */
  const stop = () => {
    for (const { id } of waiting.current.splice(0)) change(id, { doing: null, error: { message: STOPPED, retry: true } });
    running.current?.abort();
    box.current?.focus();
  };
  const fresh = () => {
    waiting.current = [];
    running.current?.abort();
    running.current = null;
    setBusy(false);
    talk.free = null;
    talk.claude = null;
    setTurns([]);
    onStart();
    box.current?.focus();
  };

  return (
    <div className="ask">
      <div className="ask__head">
        <h2 className="panel__title" tabIndex={-1} data-focus="">Ask about {title}</h2>
        {turns.length > 0 && <button type="button" className="act small" onClick={fresh}>Start over</button>}
      </div>
      {turns.length === 0 && (
        <>
          <p>Answers come from what {ix.reader} found in this app, with links to the evidence. These are answered right here, from the map:</p>
          <ul className="asks panel__part">
            {readyMade.map((q) => <li key={q}><button type="button" className="asks__item" onClick={() => { ask(q); box.current?.focus({ preventScroll: true }); }}>{q}</button></li>)}
          </ul>
        </>
      )}

      <p className="sr-only" role="status">{news(turns.at(-1))}</p>
      {turns.map((t, i) => (
        <div key={t.id} className="turn" ref={i === turns.length - 1 ? last : undefined}>
          <h3 className="turn__question">{t.question}</h3>
          {t.doing && !(consent && t.doing !== WAITING) && <p className="turn__doing" aria-hidden="true">{t.doing}…</p>}
          {consent && t.doing && t.doing !== WAITING && <Consent to={consent.to} model={t.by} onAnswer={(yes) => { consent.answer(yes); box.current?.focus(); }} />}
          {t.draft && <Answer text={settle(talk.claude?.talk.readable(t.draft) ?? t.draft)} ix={ix} />}
          {t.error && (
            <div className={`notice${t.error.message === STOPPED || t.error.message === NOT_SENT ? '' : ' notice--bad'}`} role="alert">
              <p>{t.error.message}</p>
              {t.error.retry && !busy && <button type="button" className="act" onClick={() => { ask(t.question); box.current?.focus({ preventScroll: true }); }}>Ask again</button>}
            </div>
          )}
          {t.answer && <Finished turn={t} answer={t.answer} ix={ix} workspace={workspace} shown={mapInSight && sameMarks(marks, marksOf(t.answer))} onMark={onMark} onNotes={onNotes}
            deeper={busy || readyMade.includes(t.question) || i !== turns.length - 1 ? null : { model: nameOfModel(model), ask: () => { ask(t.question, true); box.current?.focus({ preventScroll: true }); } }} />}
        </div>
      ))}

      <form className="ask__form" onSubmit={(e) => { e.preventDefault(); ask(draft); }}>
        <div className="ask__box">
          <textarea ref={box} id="ask-question" className="field" rows={2} aria-label={turns.length ? 'Follow-up question' : 'Question'} aria-describedby="ask-who" placeholder={turns.length ? 'Ask a follow-up' : 'Ask anything about this app'} value={draft} onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (!busy) ask(draft);
            }} />
          {/* Two buttons, not one that changes: a click on Stop would otherwise land on Ask and send the next question. */}
          {busy ? <button key="stop" type="button" className="btn btn--small" onClick={stop}>Stop</button>
            : <button key="ask" type="submit" className="btn btn--main btn--small" disabled={!draft.trim()}>Ask</button>}
        </div>
        <p className="ask__who">
          <span id="ask-who">{isPrivate ? `What the map can’t answer goes to ${nameOfModel(model)}, once you’ve agreed to it` : `Questions you type go to ${nameOfModel(model)}, ${model === 'free' ? 'free' : 'with your key'}`}</span>
          <button type="button" className="act" aria-expanded={settings} onClick={() => setSettings(!settings)}>{settings ? 'Close' : 'Change'}</button>
        </p>
        {settings && <Settings model={model} setModel={setModel} hasKey={key !== ''} onKey={(k, keep) => { keepKey(k, keep); setKey(k); setModel(DEFAULT_ASK_MODEL); setSettings(false); box.current?.focus(); }} onForget={() => { if (model !== 'free') running.current?.abort(); forgetKey(); setKey(''); setModel('free'); }} />}
      </form>
    </div>
  );
}

/** What a screen reader says about the latest question. Long answers are left for the reader to go through. */
const news = (t: Turn | undefined) => (!t ? '' : t.answer ? `Answered: ${t.question}` : t.doing ? `${t.doing}…` : '');

/** Asked before the first question about someone's own app leaves their browser. */
function Consent({ to, model, onAnswer }: { to: Service; model: string; onAnswer: (yes: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  return (
    // The box takes the focus, not its first button, so pressing Enter twice after a question doesn't send anything.
    <div className="notice consent" role="alertdialog" aria-label="Before anything is sent" aria-describedby="consent" tabIndex={-1} ref={box}>
      <p id="consent">The map can’t answer this by itself. {model} can try, but it needs to see your question with names and lines of code from this app. {to === 'free' ? 'They go through this site to Cloudflare, which runs the model.' : 'They go straight from your browser to Anthropic.'}</p>
      <div className="row">
        <button type="button" className="btn btn--main btn--small" onClick={() => onAnswer(true)}>Send them</button>
        <button type="button" className="btn btn--small" onClick={() => onAnswer(false)}>Don’t send</button>
        <span className="muted small">You’re asked once for each app you open.</span>
      </div>
    </div>
  );
}

function Finished({ turn, answer, ix, workspace, shown, onMark, onNotes, deeper }: { turn: Turn; answer: AskAnswer; ix: ProjectIndex; workspace: Workspace; shown: boolean; onMark: AskProps['onMark']; onNotes: () => void; /** A model, for when the map took the question for another one. */ deeper: { model: string; ask: () => void } | null }) {
  const say = useSay();
  const [failed, setFailed] = useState(false);
  const fromMap = answer.model === FROM_THE_MAP;
  const meta = fromMap ? 'Read straight from the map, with no AI model involved'
    : [turn.by, `${answer.lookups} ${answer.lookups === 1 ? 'lookup' : 'lookups'}`, answer.costUsd ? money(answer.costUsd) : null].filter(Boolean).join(', ');
  const kept = workspace.records.answers.some((a) => a.question === turn.question && a.answer === answer.answer);
  const marks = marksOf(answer);
  const keep = () => {
    const saved = workspace.change((r) => ({ ...r, answers: [{ question: turn.question, answer: answer.answer, footnote: meta, truncated: answer.truncated, toolCalls: answer.lookups }, ...r.answers] }));
    setFailed(!saved);
    if (saved) say('Answer kept in Notes');
  };
  return (
    <>
      <Answer text={answer.answer} ix={ix} />
      {answer.truncated && <p className="notice small">This answer hit its length limit and stops early.</p>}
      {answer.cites.length === 0 && <p className="notice small">This answer doesn’t point to any evidence, so treat it as a guess.</p>}
      <div className="turn__foot">
        {(marks.path || marks.cites.length > 0) && (
          <button type="button" className="btn btn--small" onClick={() => onMark(shown ? { cites: [], path: null } : marks)}>{shown ? 'Take it off the map' : marks.path ? 'Follow it on the map' : 'Show on the map'}</button>
        )}
        <button type="button" className="act small" onClick={kept ? onNotes : keep}>{kept ? 'Kept. Open Notes' : 'Keep this answer'}</button>
        <p className="turn__meta">{meta}. {!fromMap && 'Models make mistakes: check the linked parts.'}{fromMap && deeper && <>Not what you meant? <button type="button" className="act" onClick={deeper.ask}>Ask {deeper.model}</button></>}</p>
      </div>
      {failed && workspace.error && <p role="alert" className="notice notice--bad small">{workspace.error}</p>}
    </>
  );
}

function Settings({ model, setModel, hasKey, onKey, onForget }: { model: AskModel | 'free'; setModel: (m: AskModel | 'free') => void; hasKey: boolean; onKey: (key: string, keep: boolean) => void; onForget: () => void }) {
  const [draft, setDraft] = useState('');
  const [keep, setKeep] = useState(false);
  return (
    <div className="ask__settings">
      <label>Who answers
        <select className="field" value={model} onChange={(e) => setModel(e.target.value as AskModel | 'free')}>
          <option value="free">{FREE_ASK_MODEL_LABEL}: free, open model</option>
          {ASK_MODELS.map((m) => <option key={m.id} value={m.id} disabled={!hasKey}>{m.label}: {m.note}{hasKey ? '' : ' (needs your key)'}</option>)}
        </select>
      </label>
      {hasKey ? (
        <p>Your Claude key is in this browser and only goes to Anthropic. <button type="button" className="act" onClick={onForget}>Forget it</button></p>
      ) : (
        <>
          <label>Use your own Claude key
            <input className="field" type="password" placeholder="sk-ant-…" autoComplete="off" value={draft} onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (draft.trim()) onKey(draft.trim(), keep); } }} />
          </label>
          <label className="tick"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Remember it on this device</label>
          <button type="button" className="btn btn--small" disabled={!draft.trim()} onClick={() => onKey(draft.trim(), keep)}>Use this key</button>
          <p className="small muted">Claude gives better answers. Your key stays in this browser. Your questions, with the names and lines of code they need from this app, go straight to Anthropic, and you pay for them. Make a key at platform.claude.com.</p>
        </>
      )}
      <p className="small muted">Free questions, with the facts and lines of code they need from this app, go through this site to Cloudflare. They’re limited each day.</p>
    </div>
  );
}
