'use client';

// Ask about the open app, and keep asking. Free by default: an open model the site runs, limited per visitor and per
// day. The lookups run in this browser and only the conversation leaves it. With the visitor's own key, Claude
// answers instead, straight from this browser to Anthropic.
import type { Anatomy, PartIndex, ProjectIndex } from '@rea-studio/anatomy';
import { settle } from '@rea-studio/ask/answer';
import { describeAskError } from '@rea-studio/ask/errors';
import { FREE_ASK_MODEL_LABEL, FreeAskUnavailableError, FreeConversation, FROM_THE_MAP } from '@rea-studio/ask/free';
import { ASK_MODELS, DEFAULT_ASK_MODEL, type AskModel } from '@rea-studio/ask/models';
import { askable } from '@rea-studio/ask/tools';
import type { AskAnswer } from '@rea-studio/ask/types';
import { useEffect, useMemo, useRef, useState } from 'react';
import { forgetKey, keepKey, keepModel, readKey, readModel } from '../../lib/ask-key';
import { createFreeChat } from '../../lib/free-ask-transport';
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

interface Props {
  ix: ProjectIndex;
  parts: PartIndex;
  anatomy: Anatomy;
  title: string;
  workspace: Workspace;
  /** A question asked from elsewhere on the page; `n` tells repeats apart. */
  asked: { text: string; n: number } | null;
  /** Marks what an answer cites on the map. `arrived`: the answer just came in, rather than the visitor asking to see it. */
  onCite: (ids: string[], arrived?: boolean) => void;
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

/** After a release, a page that's still open can't load the parts it hasn't fetched yet. */
const OUTDATED = 'The site was updated since you opened this page. Reload it to ask Claude.';
const money = (usd: number) => `about $${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(2)}`;

export function AskPanel({ ix, parts, anatomy, title, workspace, asked, onCite }: Props) {
  const app = useMemo(() => askable(ix, parts, anatomy, title), [ix, parts, anatomy, title]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [key, setKey] = useState(readKey);
  const [model, showModel] = useState<AskModel | 'free'>(() => readModel(readKey() !== ''));
  const setModel = (m: AskModel | 'free') => { keepModel(m); showModel(m); };
  const [settings, setSettings] = useState(false);
  const running = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const free = useRef<FreeConversation | null>(null);
  const claude = useRef<import('@rea-studio/ask/claude').ClaudeConversation | null>(null);
  const next = useRef(1);
  const box = useRef<HTMLTextAreaElement>(null);
  const last = useRef<HTMLDivElement>(null);

  const change = (id: number, to: Partial<Turn> | ((t: Turn) => Partial<Turn>)) => setTurns((all) => all.map((t) => (t.id === id ? { ...t, ...(typeof to === 'function' ? to(t) : to) } : t)));

  async function ask(text: string) {
    const question = text.trim();
    if (!question || running.current) return;
    const abort = new AbortController();
    running.current = abort;
    setBusy(true);
    setDraft('');
    // The marks on the map belong to the last answer, not to this question.
    onCite([], true);
    const id = next.current++;
    const by = model === 'free' ? FREE_ASK_MODEL_LABEL : ASK_MODELS.find((m) => m.id === model)!.label;
    setTurns((all) => [...all, { id, question, doing: 'Thinking', draft: '', answer: null, by, error: null }]);
    const events = {
      signal: abort.signal,
      onLookup: (name: string, input: unknown) => change(id, { doing: doingWords(name, input, (x) => parts.partOf.get(x)?.name ?? null) }),
      onText: (delta: string) => change(id, (t) => ({ draft: t.draft + delta, doing: null })),
      onDiscard: () => change(id, { draft: '' }),
    };
    try {
      let answer: AskAnswer;
      if (model === 'free') {
        free.current ??= new FreeConversation(app, createFreeChat(location.origin));
        answer = await free.current.ask(question, events);
      } else {
        // Only this needs Anthropic's client, so it loads with the first question to Claude.
        const { ClaudeConversation } = await import('@rea-studio/ask/claude').catch(() => { throw new Error(OUTDATED); });
        if (claude.current?.isLong) claude.current = null;
        claude.current ??= new ClaudeConversation(app, key);
        answer = await claude.current.ask(question, model, events);
      }
      change(id, { answer, doing: null, draft: '' });
      if (answer.cites.length) onCite(answer.cites, true);
    } catch (e) {
      if (abort.signal.aborted) change(id, { doing: null, draft: '', error: { message: 'Stopped.', retry: true } });
      else if (e instanceof FreeAskUnavailableError) {
        change(id, { doing: null, error: { message: e.message, retry: false } });
        if (!key) setSettings(true);
      } else {
        const said = e instanceof TypeError && model === 'free' ? { message: 'Couldn’t reach this site. Check your connection.', retry: true, showKeyForm: false }
          : e instanceof Error && e.message === OUTDATED ? { message: OUTDATED, retry: false, showKeyForm: false } : describeAskError(e);
        change(id, { doing: null, draft: '', error: { message: said.message || 'Stopped.', retry: said.retry } });
        if (said.showKeyForm) setSettings(true);
      }
    } finally {
      if (running.current === abort) {
        running.current = null;
        setBusy(false);
      }
    }
  }

  const latest = useRef(ask);
  latest.current = ask;
  useEffect(() => { if (asked) void latest.current(asked.text); }, [asked]);
  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => { last.current?.scrollIntoView({ block: 'nearest' }); }, [turns.length]);
  // A new key needs a new conversation; the old one was opened with the old key.
  useEffect(() => { claude.current = null; }, [key, app]);

  const fresh = () => {
    running.current?.abort();
    free.current = null;
    claude.current = null;
    setTurns([]);
    box.current?.focus();
  };

  return (
    <div className="ask">
      <div className="ask__head">
        <h2 className="panel__title">Ask about {title}</h2>
        {turns.length > 0 && <button type="button" className="act small" onClick={fresh}>Start over</button>}
      </div>
      {turns.length === 0 && (
        <>
          <p>Answers come from what REA found in this app, with links to the evidence. You can ask follow-up questions.</p>
          <ul className="asks panel__part">
            {anatomy.questions.map((q) => <li key={q}><button type="button" className="asks__item" onClick={() => void ask(q)}>{q}</button></li>)}
          </ul>
        </>
      )}

      <p className="sr-only" role="status">{news(turns.at(-1))}</p>
      {turns.map((t, i) => (
        <div key={t.id} className="turn" ref={i === turns.length - 1 ? last : undefined}>
          <h3 className="turn__question">{t.question}</h3>
          {t.doing && <p className="turn__doing" aria-hidden="true">{t.doing}…</p>}
          {t.draft && <Answer text={settle(claude.current?.readable(t.draft) ?? t.draft)} ix={ix} />}
          {t.error && (
            <div className={`notice${t.error.message === 'Stopped.' ? '' : ' notice--bad'}`} role="alert">
              <p>{t.error.message}</p>
              {t.error.retry && !busy && <button type="button" className="act" onClick={() => void ask(t.question)}>Ask again</button>}
            </div>
          )}
          {t.answer && <Finished turn={t} answer={t.answer} ix={ix} workspace={workspace} onCite={onCite} />}
        </div>
      ))}

      <form className="ask__form" onSubmit={(e) => { e.preventDefault(); void ask(draft); }}>
        <div className="ask__box">
          <textarea ref={box} className="field" rows={2} aria-label={turns.length ? 'Follow-up question' : 'Question'} placeholder={turns.length ? 'Ask a follow-up' : 'Ask anything about this app'} value={draft} onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              void ask(draft);
            }} />
          {/* Two buttons, not one that changes: a click on Stop would otherwise land on Ask and send the next question. */}
          {busy ? <button key="stop" type="button" className="btn btn--small" onClick={() => running.current?.abort()}>Stop</button>
            : <button key="ask" type="submit" className="btn btn--main btn--small" disabled={!draft.trim()}>Ask</button>}
        </div>
        <p className="ask__who">
          <span>{model === 'free' ? `Answered by ${FREE_ASK_MODEL_LABEL}, free` : `Answered by ${ASK_MODELS.find((m) => m.id === model)!.label}, with your key`}</span>
          <button type="button" className="act" aria-expanded={settings} onClick={() => setSettings(!settings)}>{settings ? 'Close' : 'Change'}</button>
        </p>
        {settings && <Settings model={model} setModel={setModel} hasKey={key !== ''} onKey={(k, keep) => { keepKey(k, keep); setKey(k); setModel(DEFAULT_ASK_MODEL); setSettings(false); }} onForget={() => { if (model !== 'free') running.current?.abort(); forgetKey(); setKey(''); setModel('free'); }} />}
      </form>
    </div>
  );
}

/** What a screen reader says about the latest question. Long answers are left for the reader to go through. */
const news = (t: Turn | undefined) => (!t ? '' : t.answer ? `Answered: ${t.question}` : t.doing ? `${t.doing}…` : '');

function Finished({ turn, answer, ix, workspace, onCite }: { turn: Turn; answer: AskAnswer; ix: ProjectIndex; workspace: Workspace; onCite: Props['onCite'] }) {
  const fromMap = answer.model === FROM_THE_MAP;
  const meta = fromMap ? 'Read straight from the map, with no AI model involved'
    : [turn.by, `${answer.lookups} ${answer.lookups === 1 ? 'lookup' : 'lookups'}`, answer.costUsd ? money(answer.costUsd) : null].filter(Boolean).join(', ');
  const kept = workspace.records.answers.some((a) => a.question === turn.question && a.answer === answer.answer);
  return (
    <>
      <Answer text={answer.answer} ix={ix} />
      {answer.truncated && <p className="notice small">This answer hit its length limit and stops early.</p>}
      {answer.cites.length === 0 && <p className="notice small">This answer doesn’t point to any evidence, so treat it as a guess.</p>}
      <div className="turn__foot">
        {answer.cites.length > 0 && <button type="button" className="btn btn--small" onClick={() => onCite(answer.cites)}>Show on the map</button>}
        {kept ? <span className="muted small" role="status">Kept in Notes</span> : (
          <button type="button" className="act small" onClick={() => workspace.change((r) => ({ ...r, answers: [{ question: turn.question, answer: answer.answer, footnote: meta, truncated: answer.truncated, toolCalls: answer.lookups }, ...r.answers] }))}>Keep this answer</button>
        )}
        <p className="turn__meta">{meta}. {!fromMap && 'Models make mistakes: check the linked parts.'}</p>
      </div>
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
          <p className="small muted">Claude gives better answers. Your key stays in this browser, questions go straight to Anthropic, and they’re billed to you. Make a key at platform.claude.com.</p>
        </>
      )}
      <p className="small muted">Free questions, with the facts and lines of code they need from this app, go through this site to Cloudflare. They’re limited each day.</p>
    </div>
  );
}
