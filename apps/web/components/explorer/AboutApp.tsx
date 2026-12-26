import type { Anatomy, Path } from '@rea-studio/anatomy';
import { CodeAt } from './Code';
import { Words } from './Words';

interface Props {
  title: string;
  anatomy: Pick<Anatomy, 'summary' | 'checks' | 'paths' | 'questions' | 'appKind'>;
  following: string | null;
  onFollow?: ((path: string | null) => void) | undefined;
  onAsk?: ((question: string) => void) | undefined;
}

const PATHS_TITLE: Record<Anatomy['appKind'], string> = {
  electron: 'Follow a message', javascript: 'Follow a path', native: 'Follow a function', dotnet: 'Follow a method', android: 'Follow what happens', web: 'Follow a path',
};

/** Above the map on small screens, where the panel is out of sight. */
export function AppIntro({ title, summary, onMore }: { title: string; summary: Anatomy['summary']; onMore?: () => void }) {
  return (
    <div className="about">
      <h2 className="panel__title">{title}, in short</h2>
      {summary.slice(0, 2).map((s, i) => <p key={i} className="about__line"><Words text={s} /></p>)}
      {onMore && <button type="button" className="act" onClick={onMore}>{summary.length > 2 ? 'Read the rest' : 'More about it'}</button>}
    </div>
  );
}

/** The app in plain words: what it is, what to look at, and paths to follow through it. */
export function AboutApp({ title, anatomy, following, onFollow, onAsk }: Props) {
  const { summary, checks, paths, questions, appKind } = anatomy;
  return (
    <div className="about">
      <h2 className="panel__title">{title}, in short</h2>
      {summary.length ? summary.map((s, i) => <p key={i} className="about__line"><Words text={s} /></p>)
        : <p className="muted">REA didn’t find enough in this app to sum it up. The list of everything it found is under Everything.</p>}

      {paths.length > 0 && onFollow && (
        <section className="panel__part">
          <h3>{PATHS_TITLE[appKind]}</h3>
          <ul className="follow">
            {paths.slice(0, 8).map((p) => <FollowItem key={p.id} path={p} open={p.id === following} onToggle={() => onFollow(p.id === following ? null : p.id)} />)}
          </ul>
          {paths.length > 8 && <p className="muted small">{paths.length - 8} more. Pick a part on the map to see the paths through it.</p>}
        </section>
      )}

      {checks.length > 0 && (
        <section className="panel__part">
          <h3>Worth a look</h3>
          {checks.map((c) => (
            <div key={c.id} className="check">
              <h4>{c.title}</h4>
              <p><Words text={c.text} /></p>
            </div>
          ))}
        </section>
      )}

      {onAsk && (
        <section className="panel__part">
          <h3>Ask about it</h3>
          <ul className="asks">
            {questions.map((q) => <li key={q}><button type="button" className="asks__item" onClick={() => onAsk(q)}>{q}</button></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}

export function FollowItem({ path, open, onToggle }: { path: Path; open: boolean; onToggle: () => void }) {
  return (
    <li className={`follow__item${open ? ' is-open' : ''}`}>
      <button type="button" className="follow__name" aria-expanded={open} onClick={onToggle}>
        <span className={path.code ? 'code' : undefined}>{path.title}</span>
      </button>
      {open && <Steps path={path} />}
    </li>
  );
}

/** A path's steps in order, numbered as on the map. The line beside each says how sure that step is. */
export function Steps({ path, here }: { path: Path; here?: ReadonlySet<string> }) {
  return (
    <ol className="steps">
      {path.steps.map((s, i) => (
        <li key={i} className={`steps__item steps__item--${s.certainty}${here && s.ids.some((id) => here.has(id)) ? ' is-here' : ''}`}>
          <span><Words text={s.text} /></span>
          <CodeAt where={s.where} range={s.range} />
        </li>
      ))}
    </ol>
  );
}
