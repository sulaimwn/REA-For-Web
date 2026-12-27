import installing from '../public/projects/installing.json';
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

const KIND: Record<string, string> = { electron: 'Electron', javascript: 'JavaScript', dotnet: '.NET', native: 'native program', android: 'Android', web: 'website', extension: 'browser extension', 'editor-extension': 'VS Code extension', 'npm-package': 'npm package' };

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
            <p className="hero__lead">Hand it an app: the installer you downloaded, its folder, an Android app, or an extension of your browser or code editor. Your browser reads it right here, in seconds, and lays out its parts: what talks to what, and where in the app each thing was found. Nothing is uploaded, installed or run.</p>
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
          <p className="samples">jq is here <a href="/explore/jq-macos">for the Mac</a> too. And we wrote the same small notes app eight times over, for{' '}
            {ours.filter((d) => d.slug.startsWith('tiny-')).map((d, i, all) => <span key={d.slug}>{i > 0 && (i === all.length - 1 ? ' and ' : ', ')}<a href={`/explore/${d.slug}`}>{d.title.replace('Tiny Notes for ', '')}</a></span>)}. <a href={`${REPO_URL}/tree/main/fixtures/sample-apps`}>Their source code</a> is public, so you can check the maps against it.
          </p>
        </section>

        <section className="band" id="installers">
          <h2>Look before you install</h2>
          <p className="band__lead">Hand it a setup program, a package for Linux, a Mac or npm, or an extension of your browser or of VS Code. You’ll read in plain words what it does besides what it’s there for, next to the lines that say so.</p>
          <table className="deeds">
            <caption className="muted small">From four little samples that we wrote ourselves.</caption>
            {([['An installer', installing.installer], ['A browser extension', installing.extension], ['An extension of VS Code', installing.editor], ['A package for npm', installing.npm]] as const).map(([of, deeds]) => (
              <tbody key={of}>
                <tr><th scope="rowgroup" colSpan={2}>{of}</th></tr>
                {deeds.map((d) => <tr key={d.id}><td><strong>{d.title}</strong><span>{d.text}</span></td><td><code>{d.line}</code></td></tr>)}
              </tbody>
            ))}
          </table>
          <div className="row"><a className="btn" href="/upload">Look into one of yours</a> <a href="/upload#find-extension">See what all of your browser’s extensions can do</a> <a href="/upload#find-editor">Or those of VS Code</a> <a href="/upload#find-npm">Or the packages of a project</a></div>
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
              <figcaption className="muted small"><span className="code">{update.file}</span>, read from the two installed apps. © GitHub, Inc., <a href={`/projects/${update.slug}.license.txt`}>MIT license</a></figcaption>
            </figure>
          </div>
        </section>

        <section className="band" id="files">
          <h2>What you can hand it</h2>
          <p className="band__lead">What you downloaded, or what’s installed. Your browser takes the app out of its installer by itself. Nothing is installed, and nothing is run.</p>
          <table className="kinds">
            <thead><tr><th scope="col">An app for</th><th scope="col">What you downloaded</th><th scope="col">Or what’s installed already</th></tr></thead>
            <tbody>
              <tr>
                <th scope="row">Windows</th>
                <td>Its setup <span className="code">.exe</span>, <span className="code">.msi</span>, <span className="code">.msix</span> or <span className="code">.zip</span></td>
                <td>Its folder: right-click the app’s shortcut and open its file location.</td>
              </tr>
              <tr>
                <th scope="row">Mac</th>
                <td>Its <span className="code">.dmg</span>, <span className="code">.pkg</span> or <span className="code">.zip</span></td>
                <td>The app itself: drag it out of Applications.</td>
              </tr>
              <tr>
                <th scope="row">Linux</th>
                <td>Its <span className="code">.AppImage</span>, <span className="code">.deb</span>, <span className="code">.rpm</span>, <span className="code">.snap</span> or <span className="code">.tar.gz</span></td>
                <td>Its folder. For a command, <span className="code">which name</span> tells you where its file is.</td>
              </tr>
              <tr>
                <th scope="row">Android</th>
                <td>An <span className="code">.apk</span>, <span className="code">.apks</span> or <span className="code">.xapk</span>, from F-Droid or APKMirror</td>
                <td>A copy off your own phone, made with <span className="code">adb</span>.</td>
              </tr>
              <tr>
                <th scope="row">A browser</th>
                <td>An extension’s <span className="code">.crx</span>, <span className="code">.xpi</span> or <span className="code">.zip</span></td>
                <td>The folder where your browser keeps its extensions. You’ll see them all, side by side.</td>
              </tr>
              <tr>
                <th scope="row">VS Code</th>
                <td>An extension’s <span className="code">.vsix</span>, for Cursor and others like it, too</td>
                <td>The folder <span className="code">.vscode/extensions</span> in your home folder, with all of them.</td>
              </tr>
              <tr>
                <th scope="row">npm</th>
                <td>A package’s <span className="code">.tgz</span>, which <span className="code">npm pack</span> gets you</td>
                <td>Your project’s <span className="code">node_modules</span>. You’ll see which packages want to run something when they’re installed, and what that does.</td>
              </tr>
            </tbody>
          </table>
          <p className="samples">It reads Electron apps such as Slack and Notion, .NET programs, and native ones for Intel and ARM. A single file of an app will do as well: its <span className="code">app.asar</span>, an <span className="code">.exe</span>, a <span className="code">.dll</span> or an <span className="code">.so</span>. There’s <a href="/upload#where-title">step-by-step help</a> for finding each one.</p>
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
