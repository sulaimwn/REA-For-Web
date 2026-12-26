import tiny from '../public/projects/tiny-electron.preview.json';
import update from '../public/projects/update.json';
import { REA_REPO_URL, REPO_URL, SiteFooter, SiteHeader } from '../components/site/Chrome';
import { CopyLine } from '../components/site/CopyLine';
import { DropAnywhere } from '../components/site/DropAnywhere';
import { HeroMap } from '../components/site/HeroMap';
import { ThumbMap } from '../components/site/Thumb';
import { loadDemos, type DemoEntry } from '../lib/demos';
import type { Preview } from '../lib/preview';
import { SITE_JSON_LD } from '../lib/site';

// Nothing here depends on the visitor. A build that would make it depend on one should fail.
export const dynamic = 'error';

const KIND: Record<string, string> = { electron: 'Electron', javascript: 'JavaScript', dotnet: '.NET', native: 'native program', android: 'Android', web: 'website' };

export default function HomePage() {
  const demos = loadDemos();
  const ours = demos.filter((d) => d.slug.startsWith('tiny-') || d.slug === 'reaforweb-site');
  // The same release of jq, built for the Mac, looks much like the one for Windows, so it's only mentioned.
  const known = demos.filter((d) => !ours.includes(d) && d.slug !== 'jq-macos');
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(SITE_JSON_LD).replaceAll('<', '\\u003c') }} />
      <SiteHeader />
      <main id="main" className="landing">
        <section className="hero">
          <h1>See how an app is put together.</h1>
          <div>
            <p className="hero__lead">Hand it a desktop program or an Android app. Your browser reads it right here, in seconds, and lays out its parts: what talks to what, and where in the app each thing was found. Nothing is uploaded, and your app is never run.</p>
            <div className="hero__go">
              <a className="btn btn--main" href="/upload">Map your own app</a>
              <a href="/explore/github-desktop">See GitHub Desktop taken apart</a>
            </div>
            <p className="hero__drop">Or drop an app anywhere on this page.</p>
          </div>
        </section>
        <HeroMap preview={tiny as unknown as Preview} />
        <DropAnywhere />

        <section className="band" id="examples">
          <h2>Apps already taken apart</h2>
          <p className="band__lead">Every thumbnail is the app’s real map. Open one to walk through its parts, read the evidence and ask it questions.</p>
          <ul className="examples">
            {known.map((d, i) => <Example key={d.slug} demo={d} wide={i < 2} />)}
          </ul>
          <p className="samples">jq is here <a href="/explore/jq-macos">for the Mac</a> too. And we wrote the same small notes app five times over, for{' '}
            {ours.filter((d) => d.slug.startsWith('tiny-')).map((d, i, all) => <span key={d.slug}>{i > 0 && (i === all.length - 1 ? ' and ' : ', ')}<a href={`/explore/${d.slug}`}>{d.title.replace('Tiny Notes for ', '')}</a></span>)}. <a href={`${REPO_URL}/tree/main/fixtures/sample-apps`}>Their source code</a> is public, so you can check the maps against it.
          </p>
        </section>

        <section className="band" id="updates">
          <h2>See what an update changed</h2>
          <p className="band__lead">Drop two versions of an app together, and you’ll see what one has and the other doesn’t: permissions, servers, libraries, messages, settings. Some apps ship what their authors wrote. There it goes down to the line.</p>
          <div className="update">
            <div>
              <table className="changes__table">
                <caption>{update.title}, from {update.since} to {update.version}</caption>
                <thead><tr><th scope="col"><span className="sr-only">Kind</span></th><th scope="col">New</th><th scope="col">Gone</th><th scope="col">Changed</th></tr></thead>
                <tbody>{update.rows.map((r) => <tr key={r.title}><th scope="row">{r.title}</th><Amount n={r.added} side="added" /><Amount n={r.gone} side="gone" /><Amount n={r.changed} side="changed" /></tr>)}</tbody>
              </table>
              <p><a className="btn" href={`/explore/${update.slug}?view=changes`}>See the whole update</a></p>
            </div>
            <figure className="edits">
              <pre className="source"><code>{update.hunk.lines.map(({ sign, text }, i, all) => {
                const Text = sign === '+' ? 'ins' : sign === '-' ? 'del' : 'span';
                const number = (sign === '-' ? update.hunk.before : update.hunk.after) + all.slice(0, i).filter((l) => l.sign !== (sign === '-' ? '+' : '-')).length;
                return <span key={i} className={`source__line${sign === '+' ? ' is-new' : sign === '-' ? ' is-gone' : ''}`}><span className="source__number" aria-hidden="true">{number}</span><span className="edits__sign" aria-hidden="true">{sign === '-' ? '−' : sign}</span><Text>{text}{'\n'}</Text></span>;
              })}</code></pre>
              <figcaption className="muted small"><span className="code">{update.file}</span>, read from the two installed apps. © GitHub, Inc., MIT license</figcaption>
            </figure>
          </div>
        </section>

        <section className="band" id="files">
          <h2>What you can hand it</h2>
          <p className="band__lead">The app’s folder, or the one file that holds its code. Not an installer: what ends up on the computer after installing.</p>
          <table className="kinds">
            <thead><tr><th scope="col">Kind of app</th><th scope="col">File</th><th scope="col">Where it usually is</th></tr></thead>
            <tbody>
              <tr>
                <th scope="row">Electron apps <span>desktop programs made of web pages, such as Slack and Notion</span></th>
                <td className="code">app.asar</td>
                <td><p>Windows: right-click the app’s shortcut, open its file location, then look in <span className="code">resources</span>.</p><p>Mac: right-click the app, choose Show Package Contents, then <span className="code">Contents/Resources</span>.</p></td>
              </tr>
              <tr>
                <th scope="row">Windows programs <span>native or .NET</span></th>
                <td className="code">.exe, .dll</td>
                <td>Right-click the shortcut and open its file location. Pick the program, not its setup file.</td>
              </tr>
              <tr>
                <th scope="row">Android apps</th>
                <td className="code">.apk, .apks, .xapk</td>
                <td>Download one from F-Droid or APKMirror, or copy it off your own phone with <span className="code">adb</span>.</td>
              </tr>
              <tr>
                <th scope="row">Linux programs</th>
                <td className="code">.elf, .so</td>
                <td><span className="code">which name</span> tells you where a command lives. For an app with windows, take its folder.</td>
              </tr>
              <tr>
                <th scope="row">Mac programs</th>
                <td className="code">.app</td>
                <td>Drag the app itself out of Applications. Its program is in <span className="code">Contents/MacOS</span>.</td>
              </tr>
            </tbody>
          </table>
          <p className="samples">There’s <a href="/upload#where-title">step-by-step help</a> for finding each one.</p>
        </section>

        <div className="pair">
          <section>
            <h2>Then ask it things</h2>
            <p>Ask in plain words. Common questions are answered straight from the map, at once. Others go to a free open model, or to Claude if you bring your own key. Every answer links to the parts it’s about, so you can check it.</p>
            <p>You can also connect the example apps to Claude, or any other assistant that speaks MCP:</p>
            <CopyLine text="https://reaforweb.com/api/mcp" label="the MCP address" />
            <p><a href={`${REPO_URL}/blob/main/docs/mcp.md`}>How to connect it</a>, also to apps on your own computer.</p>
          </section>
          <section>
            <h2>What happens to your file</h2>
            <ul>
              <li>It stays with you. Your browser reads the app by itself, and the map is gone when you close the tab, unless you save it.</li>
              <li>Nothing in it is ever started. It’s read the way you’d read a document.</li>
              <li>For Electron apps there’s more to have: <a href={REA_REPO_URL}>REA</a>, the open-source analyzer this site is built around, also reads the packages inside and how every file loads the others. From the finished map you can hand your app to it.</li>
              <li>Only then is it uploaded, up to 512 MB. It’s read in a sealed container with no network, and deleted right after. The map stays on the server. Only the tab that sent the app can open it, for a day.</li>
              <li>Rather run REA yourself? For an Electron app, <a href="/open#rea-alone">one command</a> does it on your own computer.</li>
            </ul>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

const Amount = ({ n, side }: { n: number; side: 'added' | 'gone' | 'changed' }) => <td className={n ? `num changes__n change--${side}` : 'num'}>{n > 0 && n.toLocaleString('en-US')}</td>;

function Example({ demo, wide }: { demo: DemoEntry; wide: boolean }) {
  return (
    <li className={`example${wide ? ' example--wide' : ''}`}>
      <a href={`/explore/${demo.slug}`}>
        <div className="example__map"><ThumbMap thumb={demo.thumb} /></div>
        <h3>{demo.title} <span className="example__kind">{KIND[demo.appKind]}</span></h3>
        <p>{demo.blurb}</p>
      </a>
    </li>
  );
}
