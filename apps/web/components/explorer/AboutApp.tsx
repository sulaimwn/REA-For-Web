import { capital, type Anatomy, type Path, type Reader } from '@rea-studio/anatomy';
import type { ReactNode } from 'react';
import { CodeAt } from './Code';
import { Words } from './Words';

type Told = Pick<Anatomy, 'summary' | 'checks' | 'paths' | 'questions' | 'appKind' | 'installing'>;

interface Props {
  title: string;
  /** What the app is, for one of the site's own examples. */
  what?: string | null;
  anatomy: Told;
  following: string | null;
  onFollow?: ((path: string | null) => void) | undefined;
  onAsk?: ((question: string) => void) | undefined;
  /** An example with paths, to offer when this app has none. */
  elsewhere?: { title: string; href: string } | null;
  reader?: Reader;
  /** What else can be done with this app. Stands right below the summary. */
  more?: ReactNode;
}

const PATHS_TITLE: Record<Anatomy['appKind'], string> = {
  electron: 'Follow a message', javascript: 'Follow a path', native: 'Follow a function', dotnet: 'Follow a method', android: 'Follow what happens', web: 'Follow a path', extension: 'Follow a message', 'editor-extension': 'Follow a command', 'npm-package': 'Follow what happens',
};
/** Why there may be nothing to follow. A gap without a word would look like a fault of the page. */
const NO_PATHS: Partial<Record<Anatomy['appKind'], string>> = {
  electron: 'couldn’t follow any message all the way, from the page that sends it to the code that answers it.',
  dotnet: 'didn’t find a chain of calls that could be followed from start to finish.',
  native: 'didn’t find a chain of calls that could be followed from start to finish.',
  android: 'didn’t find a chain that could be followed from the home screen on.',
  extension: 'couldn’t follow any message all the way, from the part that sends it to the code that answers it.',
  'editor-extension': 'couldn’t follow any command to something that its code does.',
  'npm-package': 'found nothing in its code that starts a program, asks a server or changes a file.',
};

/** Above the map on small screens, where the panel is out of sight. */
export function AppIntro({ title, what = null, anatomy, following, onFollow, onMore }: Pick<Props, 'title' | 'what' | 'following' | 'onFollow'> & { anatomy: Omit<Told, 'questions'>; onMore?: () => void }) {
  const { summary, checks, paths, appKind, installing } = anatomy;
  // What an installer does to a computer comes before how the app is set up.
  const notable = [...new Set([...installing.filter((d) => d.isNotable), ...checks].map((c) => c.title[0]!.toLowerCase() + c.title.slice(1)))];
  return (
    <div className="about">
      <h2 className="panel__title">{title}, in short</h2>
      {what && <p className="about__line">{what}</p>}
      {summary.slice(0, what ? 1 : 2).map((s, i) => <p key={i} className="about__line"><Words text={s} /></p>)}
      {onMore && notable.length > 0 && <p className="about__line"><strong>Worth a look:</strong> {notable.slice(0, 2).join(', ')}{notable.length > 2 && ` and ${notable.length === 3 ? 'one more thing' : `${notable.length - 2} more things`}`}.</p>}
      {onMore && <button type="button" className="act" onClick={onMore}>{summary.length > 2 || notable.length > 0 ? 'Read more about it' : 'More about it'}</button>}
      {onFollow && paths.length > 0 && (
        <div className="about__follow" role="group" aria-label={PATHS_TITLE[appKind]}>
          <span aria-hidden="true">{PATHS_TITLE[appKind]}</span>
          {paths.slice(0, 4).map((p) => (
            <button key={p.id} type="button" className={`btn btn--small${p.code ? ' code' : ''}`} aria-pressed={p.id === following} onClick={() => onFollow(p.id === following ? null : p.id)}>{p.title}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The app in plain words: what it is, what to look at, and paths to follow through it. */
export function AboutApp({ title, what = null, anatomy, following, onFollow, onAsk, elsewhere = null, reader = 'REA', more = null }: Props) {
  const { summary, checks, paths, questions, appKind, installing } = anatomy;
  // The answer to "How is this app put together?" is what stands right above it.
  const asks = questions.filter((q) => q !== 'How is this app put together?');
  return (
    <div className="about">
      <h2 className="panel__title" tabIndex={-1} data-focus="">{title}, in short</h2>
      {what && <p className="about__line">{what}</p>}
      {summary.length ? summary.map((s, i) => <p key={i} className="about__line"><Words text={s} /></p>)
        : <p className="muted">{capital(reader)} didn’t find enough in this app to sum it up. The list of everything it found is under Everything.</p>}
      {more}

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

      {installing.length > 0 && (
        <section className="panel__part">
          <h3>What installing it does</h3>
          <p className="muted small">Besides copying its files, as the installer’s own instructions have it. Nothing was installed here.</p>
          {installing.map((d) => (
            <div key={d.id} className="check">
              <h4>{d.title}</h4>
              <p><Words text={d.text} /></p>
              {d.lines.length > 0 && (
                <details className="check__lines">
                  <summary>In its own words</summary>
                  <pre className="source"><code>{d.lines.slice(0, 40).join('\n')}</code></pre>
                </details>
              )}
            </div>
          ))}
        </section>
      )}

      {onFollow && (paths.length > 0 || NO_PATHS[appKind]) && (
        <section className="panel__part">
          <h3>{PATHS_TITLE[appKind]}</h3>
          {paths.length > 0 ? (
            <ul className="follow">
              {paths.slice(0, 8).map((p) => <FollowItem key={p.id} path={p} open={p.id === following} onToggle={() => onFollow(p.id === following ? null : p.id)} />)}
            </ul>
          ) : <p className="muted">{capital(reader)} {NO_PATHS[appKind]}{elsewhere && <> <a href={elsewhere.href}>{elsewhere.title}</a> has some.</>}</p>}
          {paths.length > 8 && <p className="muted small">{paths.length - 8} more. Pick a part on the map to see the paths through it.</p>}
        </section>
      )}

      {onAsk && asks.length > 0 && (
        <section className="panel__part">
          <h3>Ask about it</h3>
          <ul className="asks">
            {asks.map((q) => <li key={q}><button type="button" className="asks__item" onClick={() => onAsk(q)}>{q}</button></li>)}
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
          {s.certainty === 'inferred' && <span className="sr-only"> Worked out from the code.</span>}
          {s.certainty === 'heuristic' && <span className="steps__sure">This site’s guess</span>}
        </li>
      ))}
    </ol>
  );
}
