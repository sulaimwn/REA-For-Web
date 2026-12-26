import type { ReactNode } from 'react';
import { REPO_URL } from '../../lib/site';
import { ThemeSwitch } from '../ThemeSwitch';

export { REPO_URL };
export const REA_REPO_URL = 'https://github.com/morluto/rea';

/** Two parts and the wire between them, on the mat. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#17594a" />
      <path d="M13 10.500c8 0-1 11 6 11" fill="none" stroke="#ffdf4f" strokeWidth="2.600" />
      <rect x="4.500" y="6.500" width="10" height="8" rx="1.500" fill="#fff" />
      <rect x="17.500" y="17.500" width="10" height="8" rx="1.500" fill="#fff" />
    </svg>
  );
}

export function Mark() {
  return <a className="mark" href="/"><Logo /><span>REA for Web</span></a>;
}

export function SiteHeader({ here }: { here?: 'upload' | 'open' }) {
  return (
    <header className="site-head">
      <a className="skip" href="#main">Skip to the page</a>
      <Mark />
      <nav aria-label="Site">
        <a href="/#examples">Examples</a>
        <a href="/upload" aria-current={here === 'upload' ? 'page' : undefined}>Map an app</a>
        <a href="/open" aria-current={here === 'open' ? 'page' : undefined}>Open a map</a>
        <a href={REPO_URL}>GitHub</a>
        <a href={REA_REPO_URL}>REA</a>
      </nav>
      <ThemeSwitch />
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-foot">
      <p>The examples, and the full analysis of Electron apps, are the work of <a href={REA_REPO_URL}>REA</a>, an open-source reverse-engineering tool by morluto. REA for Web is a separate project: it draws and explains what REA finds, and reads apps by itself in your browser.</p>
      <p>Free and open source under the MIT license. <a href={REPO_URL}>Source on GitHub</a>, <a href={`${REPO_URL}/issues`}>report a problem</a>.</p>
    </footer>
  );
}

/** A page of words: upload, open, errors. */
export function Page({ here, children }: { here?: 'upload' | 'open'; children: ReactNode }) {
  return (
    <>
      <SiteHeader {...(here ? { here } : {})} />
      <main id="main" className="page">{children}</main>
      <SiteFooter />
    </>
  );
}
