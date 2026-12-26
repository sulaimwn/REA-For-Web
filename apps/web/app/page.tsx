import tiny from '../public/projects/tiny-electron.preview.json';
import { REA_REPO_URL, REPO_URL, SiteFooter, SiteHeader } from '../components/site/Chrome';
import { CopyLine } from '../components/site/CopyLine';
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
  const known = demos.filter((d) => !ours.includes(d));
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(SITE_JSON_LD).replaceAll('<', '\\u003c') }} />
      <SiteHeader />
      <main id="main" className="landing">
        <section className="hero">
          <h1>See how an app is put together.</h1>
          <div>
            <p className="hero__lead">Hand it a desktop program or an Android app. It lays out the parts, shows what talks to what, and says where in the app it found each thing. For Electron apps, that’s the line of code itself. An open-source analyzer called <a href={REA_REPO_URL}>REA</a> reads your app. It never runs it.</p>
            <div className="hero__go">
              <a className="btn btn--main" href="/upload">Upload an app</a>
              <a href="/explore/github-desktop">See GitHub Desktop taken apart</a>
            </div>
          </div>
        </section>
        <HeroMap preview={tiny as unknown as Preview} />

        <section className="band" id="examples">
          <h2>Apps already taken apart</h2>
          <p className="band__lead">Every thumbnail is the app’s real map. Open one to walk through its parts, read the evidence and ask it questions.</p>
          <ul className="examples">
            {known.map((d, i) => <Example key={d.slug} demo={d} wide={i < 2} />)}
          </ul>
          <p className="samples">We also wrote the same small notes app five times over, for{' '}
            {ours.filter((d) => d.slug.startsWith('tiny-')).map((d, i, all) => <span key={d.slug}>{i > 0 && (i === all.length - 1 ? ' and ' : ', ')}<a href={`/explore/${d.slug}`}>{d.title.replace('Tiny Notes for ', '')}</a></span>)}. <a href={`${REPO_URL}/tree/main/fixtures/sample-apps`}>Their source code</a> is public, so you can check the maps against it.
          </p>
        </section>

        <section className="band" id="files">
          <h2>What you can hand it</h2>
          <p className="band__lead">One program file, up to 512 MB. Not an installer: the file that ends up on the computer after installing.</p>
          <table className="kinds">
            <thead><tr><th scope="col">Kind of app</th><th scope="col">File</th><th scope="col">Where it usually is</th></tr></thead>
            <tbody>
              <tr>
                <th scope="row">Electron apps <span>desktop programs made of web pages, such as Discord, Slack and Obsidian</span></th>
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
                <td className="code">.apk</td>
                <td>Download one from F-Droid, or copy it off your own phone with <span className="code">adb</span>.</td>
              </tr>
              <tr>
                <th scope="row">Linux programs</th>
                <td className="code">.elf, .so</td>
                <td><span className="code">which name</span> tells you where a command lives. If the file has no ending, add <span className="code">.elf</span>.</td>
              </tr>
              <tr>
                <th scope="row">Mac programs</th>
                <td className="code">.macho, .dylib</td>
                <td>Inside the app, in <span className="code">Contents/MacOS</span>. It has to be for one kind of processor.</td>
              </tr>
            </tbody>
          </table>
          <p className="samples"><a href="/upload">Upload an app</a> has step-by-step help for finding each one.</p>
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
              <li>It’s read inside a sealed container with no network. Nothing in it is ever started.</li>
              <li>The file is deleted once it’s been read. The map stays on the server, and can hold lines of the app’s code.</li>
              <li>Only the browser tab that uploaded a file can open its map, for a day. Save it if you want to keep it. Someone who uploads the very same file gets the same map.</li>
              <li>Three uploads a day from one network, one app at a time. Large apps can take many minutes.</li>
              <li>Rather keep it to yourself? <a href="/open">Analyze it on your own computer</a> and open the result here, without uploading anything.</li>
            </ul>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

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
