'use client';

import { Page } from '../components/site/Chrome';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <Page>
      <h1>Something broke on this page</h1>
      <p className="page__lead">It’s a fault in the site, not in your app. Trying again often works.</p>
      <div className="go">
        <button type="button" className="btn btn--main" onClick={reset}>Try again</button>
        <a className="btn" href="/">Front page</a>
      </div>
    </Page>
  );
}
