'use client';

import { createContext, useContext, useEffect, type ReactNode } from 'react';
import type { Identified } from '../../lib/identify-upload';
import { CopyLine } from './CopyLine';

type Help = Exclude<NonNullable<Identified['help']>, 'local' | 'map' | 'folder'>;
const anchor = (help: Help) => `find-${help}`;

/** Opens the part of the guide that helps and moves there. */
export function showGuide(help: NonNullable<Identified['help']>): void {
  if (help === 'local' || help === 'map') return;
  // A folder is wanted for Electron apps, and where theirs is depends on the system.
  const guide = help === 'folder' ? document.querySelector('.guide[open]') ?? document.getElementById(anchor('windows')) : document.getElementById(anchor(help));
  if (!(guide instanceof HTMLDetailsElement)) return;
  guide.open = true;
  guide.scrollIntoView({ block: 'start' });
  guide.querySelector('summary')?.focus({ preventScroll: true });
}

const P = ({ children }: { children: ReactNode }) => <span className="code">{children}</span>;
const Keys = ({ children }: { children: ReactNode }) => <kbd>{children}</kbd>;

/** The guide for the system a browser says it runs on. */
const guideFor = (userAgent: string): Help | null => (/Windows/u.test(userAgent) ? 'windows' : /Android/u.test(userAgent) ? 'android' : /Macintosh/u.test(userAgent) ? 'macos' : /Linux/u.test(userAgent) ? 'linux' : null);

/** How to find the one file that holds an app's code. Starts open at the visitor's own system, which a phone has first. */
export function WhereToFind({ userAgent }: { userAgent: string }) {
  const mine = guideFor(userAgent);
  // A link from another page can lead to one of the guides, and a closed one would say nothing.
  useEffect(() => { const guide = document.getElementById(location.hash.slice(1)); if (guide instanceof HTMLDetailsElement) { guide.open = true; guide.scrollIntoView(); } }, []);
  const android = (
      <Guide id="android" title="An Android app">
        <h3>Without a computer</h3>
        <ul className="bullets">
          <li>Open-source apps: find the app on <a href="https://f-droid.org">F-Droid</a> and tap <strong>Download APK</strong>.</li>
          <li>An app you’ve installed: an APK extractor app can save a copy. Pick the <P>.apk</P> or <P>.apks</P> file it makes. This page works on the phone itself, too.</li>
          <li>From APKMirror, take either kind of file. A <strong>BUNDLE</strong> is the app in several parts, which are read as one.</li>
        </ul>
        <h3>With a computer</h3>
        <ol className="numbered">
          <li>On the phone, open Settings and About phone, and tap <strong>Build number</strong> seven times. Then turn on <strong>USB debugging</strong> in Developer options.</li>
          <li>Install Google’s platform tools on the computer, connect the phone and accept the question on its screen. Then list your apps:<CopyLine label="the list command" text="adb shell pm list packages -3" /></li>
          <li>Ask where the app is. There’s one line for each of its parts. Copy every one over, then drop them here all at once: they’re read as one app.<CopyLine label="the copy commands" text={'adb shell pm path com.example.app\nadb pull /data/app/…/base.apk\nadb pull /data/app/…/split_config.arm64_v8a.apk'} /></li>
        </ol>
      </Guide>
  );
  return (
    <Mine.Provider value={mine}><section className="where" aria-labelledby="where-title">
      <h2 id="where-title">Finding your app’s file</h2>
      {mine === 'android' ? <p>Your browser reads the app right here on your phone. Nothing is sent anywhere.</p>
        : <p>Do you still have what you downloaded, such as a setup program, a <P>.dmg</P> or a <P>.deb</P>? Drop that. Your browser takes the app out of it, right here, without installing or running anything. If not, the app is on your computer. Drop its folder, and the right file in there is found for you. Nothing is sent anywhere.</p>}
      {mine === 'android' && android}

      <Guide id="windows" title="An app on Windows">
        <ol className="numbered">
          <li>Open the app. Press <Keys>Ctrl Shift Esc</Keys> for Task Manager, right-click the app and choose <strong>Open file location</strong>.</li>
          <li>Drag that folder onto the green box, or pick it above. That’s usually all it takes, and it shows the most: also which Electron the app runs on, and the programs it brings along.</li>
          <li>Is there a folder called <P>resources</P> in it? It’s an Electron app, like Slack or Notion, and its code is in a file called <P>app.asar</P> or a folder called <P>app</P> in there.</li>
          <li>No such folder? Then the highlighted program is the one. If a <P>.dll</P> with the same name sits next to it, that has the code.</li>
        </ol>
        <p>For Discord, drop its whole <P>app-…</P> folder. Its <P>app.asar</P> only holds the start-up screen, and the rest is found for you in <P>modules</P>.</p>
        <p>Not sure which of your apps will work? Paste this into PowerShell to list the ones that keep their code in <P>app.asar</P>. Microsoft Store apps aren’t included.</p>
        <CopyLine label="the PowerShell command" text={`Get-ChildItem $env:LOCALAPPDATA, $env:ProgramFiles, \${env:ProgramFiles(x86)} -Filter app.asar -Recurse -Depth 4 -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object LastWriteTime, FullName`} />
      </Guide>
      <Guide id="windows-store" title="Slack and other Microsoft Store apps">
        <p>Windows may not let you open their folder. Paste this into PowerShell with your app’s name in place of <P>slack</P>. It copies what’s needed to a <P>my-app</P> folder in your Downloads. Pick that folder above.</p>
        <CopyLine label="the PowerShell commands" text={`$to = New-Item -ItemType Directory "$HOME\\Downloads\\my-app" -Force
Get-AppxPackage *slack* | ForEach-Object { Get-Item "$($_.InstallLocation)\\app\\resources\\app.asar*" -ErrorAction SilentlyContinue } | Copy-Item -Destination $to -Recurse`} />
      </Guide>
      <Guide id="dotnet" title="A .NET program, or something you built yourself">
        <p>Take the <P>.dll</P> with your program’s name, in the same folder as the <P>.exe</P>. In newer .NET the <P>.exe</P> only starts it. Older .NET Framework programs have no such <P>.dll</P>: use the <P>.exe</P>.</p>
      </Guide>
      <Guide id="macos" title="An app on a Mac">
        <p>In Finder, open Applications and drag the app itself onto the green box. The right file inside is found for you. A <P>.dmg</P> can be dropped as it is, too.</p>
        <p>To pick it by hand: right-click the app, choose <strong>Show Package Contents</strong>, then open <P>Contents</P> and <P>Resources</P> and look for <P>app.asar</P>, or for <P>app-arm64.asar</P> and <P>app-x64.asar</P>, where either will do. If there’s no <P>.asar</P> file, open <P>Contents</P> and <P>MacOS</P> and pick the program named after the app.</p>
        <p>Many Mac programs hold one copy for Intel and one for Apple silicon. Your browser reads one of them. Both do the same.</p>
      </Guide>
      <Guide id="linux" title="A program on Linux">
        <p>This finds installed Electron apps. Copy the <P>resources</P> folder a file is in to your home folder, then pick the copy above.</p>
        <CopyLine label="the find command" text="find /opt /usr/lib /usr/share /snap /var/lib/flatpak ~/.local/share/flatpak -name app.asar 2>/dev/null" />
        <p>For any other program, such as htop:</p>
        <CopyLine label="the copy command" text={'cp "$(readlink -f "$(command -v htop)")" ~/htop.elf'} />
        <p>An AppImage, a <P>.deb</P>, an <P>.rpm</P> or a snap can be dropped as it is.</p>
      </Guide>
      {mine !== 'android' && android}
      {mine !== 'android' && (
        <Guide id="extension" title="The extensions of your browser">
          <h3>Chrome, Edge, Brave and others like them</h3>
          <ol className="numbered">
            <li>Type <P>chrome://version</P> into the address bar. In Edge it’s <P>edge://version</P>. Copy what it says next to <strong>Profile path</strong>.</li>
            <li>Paste that into the address bar of a File Explorer window. In a Mac’s Finder, press <Keys>⇧ ⌘ G</Keys> first.</li>
            <li>Drag the folder called <P>Extensions</P> from there onto the green box. You’ll see all of your extensions side by side: which websites each of them can read, and what else it can do.</li>
          </ol>
          <h3>Firefox</h3>
          <p>Type <P>about:support</P> into the address bar, and open the <strong>Profile Folder</strong> from there. The folder called <P>extensions</P> in it has all of yours.</p>
          <h3>One that you don’t have yet</h3>
          <p>On <a href="https://addons.mozilla.org">addons.mozilla.org</a>, right-click <strong>Add to Firefox</strong> and save the file. That <P>.xpi</P> can be dropped as it is, and so can a <P>.crx</P>.</p>
        </Guide>
      )}
      {mine !== 'android' && (
        <Guide id="editor" title="The extensions of VS Code">
          <p>They run with all of your rights, and VS Code asks for no permissions on their behalf. Here’s how to see what each of them does:</p>
          <ol className="numbered">
            <li>Open your home folder. On Windows, type <P>%USERPROFILE%</P> into the address bar of a File Explorer window. In a Mac’s Finder, press <Keys>⇧ ⌘ H</Keys>, then <Keys>⇧ ⌘ .</Keys> to see hidden folders.</li>
            <li>Drag the folder called <P>.vscode</P> onto the green box. For Cursor it’s <P>.cursor</P>, for Windsurf <P>.windsurf</P>, and for VSCodium <P>.vscode-oss</P>.</li>
          </ol>
          <p>To look at one before you install it, get its <P>.vsix</P>. On <a href="https://open-vsx.org">open-vsx.org</a> each has a <strong>Download</strong> button.</p>
        </Guide>
      )}
      {mine !== 'android' && (
        <Guide id="npm" title="Packages for npm">
          <p>Some packages have npm run a script when they’re installed. Since version 12, npm leaves that out until you allow it for each of them. Here’s how to see what you’d allow:</p>
          <ul>
            <li><strong>All packages of a project:</strong> drag its <P>node_modules</P> folder onto the green box. Those that want to run something come first, each with what that does.</li>
            <li><strong>One that you don’t have yet:</strong> this gets its archive, without installing or running anything. Then drop the <P>.tgz</P>.</li>
          </ul>
          <CopyLine label="the npm command" text="npm pack esbuild" />
        </Guide>
      )}
    </section></Mine.Provider>
  );
}

const Mine = createContext<Help | null>(null);

function Guide({ id, title, children }: { id: Help; title: string; children: ReactNode }) {
  return (
    <details id={anchor(id)} className="guide" open={useContext(Mine) === id || undefined}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

