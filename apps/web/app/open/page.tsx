import type { Metadata } from 'next';
import { MapApp } from '../../components/MapApp';
import { REA_REPO_URL, REPO_URL } from '../../components/site/Chrome';
import { CopyLine } from '../../components/site/CopyLine';
import { pageMetadata, SITE_NAME } from '../../lib/site';

export const metadata: Metadata = pageMetadata({ title: `Open a map | ${SITE_NAME}`, description: 'Open a map you saved, or one that REA made on your own computer. Your browser reads the file itself. Nothing is uploaded.', path: '/open' });

export default function OpenPage() {
  return (
    <MapApp here="open" heading={
      <>
        <h1>Open a map</h1>
        <p className="page__lead">Drop a map here that you saved, or that REA made on your own computer. An app works just as well: your browser reads it by itself.</p>
      </>
    }>
      <h2>What your browser can read</h2>
      <dl className="reads">
        <div><dt>Finished maps</dt><dd>The <span className="code">.studio.json</span> that this site saves, and the <span className="code">.rea.json</span> that REA writes.</dd></div>
        <div><dt>Electron apps</dt><dd>Slack, Notion, VS Code and thousands more. Their code is in a file called <span className="code">app.asar</span>, or a folder called <span className="code">app</span>, inside <span className="code">resources</span>.</dd></div>
        <div><dt>.NET programs</dt><dd>An <span className="code">.exe</span> or <span className="code">.dll</span>, also ones packed into a single file.</dd></div>
        <div><dt>Windows, Linux and Mac programs</dt><dd>For Intel, AMD and 64-bit ARM processors, whatever they were written in. Go programs are told by their packages. Excel’s 80 MB take about five seconds.</dd></div>
        <div><dt>Android apps</dt><dd>An <span className="code">.apk</span>, an app in several parts (<span className="code">.apks</span>, <span className="code">.xapk</span> or <span className="code">.apkm</span>), or an App Bundle (<span className="code">.aab</span>). YouTube takes about four seconds.</dd></div>
      </dl>
      <p>For a desktop app, the easiest way is to drop its installer or its whole folder: the right file is found for you. There’s also <a href="/upload#where-title">step-by-step help for finding it</a>.</p>
      <p className="muted">Asking the open map a question is the one thing that can send something: when the map itself has no answer, the page asks you first.</p>

      <h2 id="rea">With REA, on your own computer</h2>
      <p><a href={REA_REPO_URL}>REA</a> is the full analyzer. It takes minutes rather than seconds, and it also reads what your browser can’t: the packages inside an Electron app, programs for uncommon processors, and websites. It only reads an app and never starts it.</p>
      <ol className="numbered">
        <li>
          Get this project’s tool once. You need Git and <a href="https://nodejs.org">Node.js</a> 24 (24.22.1 or newer) or 26 (26.12.1 or newer).
          <CopyLine text={`git clone ${REPO_URL}`} label="the download command" />
          <CopyLine text="cd REA-For-Web" label="the command that opens the folder" />
          <CopyLine text="npm ci --ignore-scripts" label="the install command" />
        </li>
        <li>
          Point it at an app.
          <CopyLine text={'npm run analyze -w rea-studio -- "path/to/installer-or-app"'} label="the analyze command" />
        </li>
        <li>It writes <span className="code">app.studio.json</span> in the REA-For-Web folder. Drop that on the green box above.</li>
      </ol>
      <p className="muted">If Windows says that running scripts is disabled, type <span className="code">npm.cmd</span> instead of <span className="code">npm</span>. REA is a large download the first time.</p>

      <h2>What the command can read</h2>
      <dl className="reads">
        <div><dt>Electron, JavaScript and .NET</dt><dd>An installer or a package, the folder an app is installed in, an <span className="code">.asar</span> file, an <span className="code">.exe</span> or a <span className="code">.dll</span>. Nothing else to install.</dd></div>
        <div><dt>Native programs</dt><dd>Windows, Linux or Mac. Needs <a href="https://ghidra-sre.org">Ghidra</a> 12.2 and JDK 25, with <span className="code">GHIDRA_INSTALL_DIR</span> set to Ghidra’s folder. Linux and Mac programs can’t be read on Windows.</dd></div>
        <div><dt>Android apps</dt><dd>An <span className="code">.apk</span>. Needs a full JDK 17 or newer and <a href="https://github.com/1013503897/jadx-headless-mcp/releases/tag/v0.8.0">jadx-headless-mcp</a> 0.8.0, with <span className="code">REA_JADX_MCP_JAR</span> set to its JAR file.</dd></div>
        <div><dt>Websites</dt><dd>An <span className="code">https://</span> address. It opens in a fresh, hidden Chrome, so the page does run there.</dd></div>
      </dl>
      <p>More in the <a href={`${REPO_URL}/blob/main/apps/cli/README.md`}>command’s own guide</a>.</p>

      <h2 id="rea-alone">With REA alone</h2>
      <p>For an Electron app, one command does it. Drop the file it writes on the green box, together with <span className="code">app.asar</span> if you want to see the code:</p>
      <CopyLine text={'npx rea-agents@7.2.0 analyze-javascript-application "path/to/app.asar" --detail summary --evidence_output my-app.rea.json --no-retain'} label="the command" />
    </MapApp>
  );
}
