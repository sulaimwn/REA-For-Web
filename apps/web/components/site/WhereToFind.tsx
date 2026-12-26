'use client';

import { useEffect, type ReactNode } from 'react';
import type { Identified } from '../../lib/identify-upload';

type Help = Exclude<NonNullable<Identified['help']>, 'local'>;
const anchor = (help: Help) => `find-${help}`;

/** Opens the part of the guide that helps and moves there. */
export function showGuide(help: NonNullable<Identified['help']>): void {
  if (help === 'local') return;
  const guide = document.getElementById(anchor(help));
  if (!(guide instanceof HTMLDetailsElement)) return;
  guide.open = true;
  guide.scrollIntoView({ block: 'start' });
  guide.querySelector('summary')?.focus({ preventScroll: true });
}

const P = ({ children }: { children: ReactNode }) => <span className="code">{children}</span>;
const Keys = ({ children }: { children: ReactNode }) => <kbd>{children}</kbd>;

/** How to find the one file that holds an app's code. Opens at the visitor's own system. */
export function WhereToFind() {
  useEffect(() => {
    const ua = navigator.userAgent;
    const mine: Help | null = /Windows/u.test(ua) ? 'windows' : /Android/u.test(ua) ? 'android' : /Macintosh/u.test(ua) ? 'macos' : /Linux/u.test(ua) ? 'linux' : null;
    const guide = mine && document.getElementById(anchor(mine));
    if (guide instanceof HTMLDetailsElement) guide.open = true;
  }, []);
  return (
    <section className="where" aria-labelledby="where-title">
      <h2 id="where-title">Finding the right file</h2>
      <p>What you download is usually an installer. The app itself is the file that ends up on your computer afterwards.</p>

      <Guide id="windows" title="An app on Windows">
        <ol className="numbered">
          <li>Open the app. Press <Keys>Ctrl Shift Esc</Keys> for Task Manager, right-click the app in the list and choose <strong>Open file location</strong>.</li>
          <li>If there’s a <P>resources</P> folder there, it’s an Electron app. Its code is <P>app.asar</P> inside that folder. Discord, Slack and Notion work this way.</li>
          <li>If not, pick the <P>.exe</P> itself.</li>
        </ol>
        <p>You can also drop the whole folder on the green mat, and we’ll look for <P>app.asar</P> in it.</p>
      </Guide>
      <Guide id="windows-store" title="An app from the Microsoft Store">
        <p>Windows keeps these in a locked folder, but Task Manager’s <strong>Open file location</strong> still gets you there. Copy the file to your desktop and pick the copy.</p>
      </Guide>
      <Guide id="dotnet" title="A .NET program">
        <p>In newer .NET programs the <P>.exe</P> is only a starter. The code is in the <P>.dll</P> with the same name, right next to it.</p>
      </Guide>
      <Guide id="macos" title="An app on a Mac">
        <ol className="numbered">
          <li>Drag the app out of your Applications folder and drop it on the green mat. We’ll find the right file inside.</li>
          <li>To look yourself, right-click the app and choose <strong>Show Package Contents</strong>. An Electron app has <P>Contents/Resources/app.asar</P>. For any other, pick the program in <P>Contents/MacOS</P>.</li>
        </ol>
        <p>Many Mac programs hold one copy for Intel and one for Apple silicon. We’ll offer to take one out.</p>
      </Guide>
      <Guide id="linux" title="A program on Linux">
        <ol className="numbered">
          <li>For a command, <P>readlink -f $(which name)</P> prints its real file.</li>
          <li>Desktop apps are usually under <P>/opt</P>, <P>/usr/lib</P> or <P>/snap</P>. If there’s a <P>resources</P> folder, pick <P>app.asar</P> in it.</li>
          <li>An AppImage is a whole app in one file. Run it with <P>--appimage-extract</P>, then look in <P>squashfs-root</P>.</li>
        </ol>
      </Guide>
      <Guide id="android" title="An Android app">
        <ol className="numbered">
          <li>Open-source apps: get the <P>.apk</P> from <a href="https://f-droid.org">F-Droid</a> or from the project’s own page.</li>
          <li>An app on your phone: connect it, then run <P>adb shell pm path com.example.app</P> and <P>adb pull</P> the <P>base.apk</P> it lists.</li>
          <li>Got an <P>.xapk</P> or <P>.apks</P>? Drop it as it is. We’ll take the right part out.</li>
        </ol>
      </Guide>
    </section>
  );
}

function Guide({ id, title, children }: { id: Help; title: string; children: ReactNode }) {
  return (
    <details id={anchor(id)} className="guide">
      <summary>{title}</summary>
      {children}
    </details>
  );
}
