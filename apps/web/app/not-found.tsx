import type { Metadata } from 'next';
import { Page } from '../components/site/Chrome';
import { loadDemos } from '../lib/demos';
import { pageMetadata, SITE_NAME } from '../lib/site';

// Next tells search engines to skip this page by itself.
export const metadata: Metadata = pageMetadata({ title: `Page not found | ${SITE_NAME}` });

export default function NotFound() {
  return (
    <Page>
      <h1>There’s nothing here</h1>
      <p className="page__lead">This page doesn’t exist, or it was moved. These do:</p>
      <ul className="bullets" style={{ marginTop: 16 }}>
        <li><a href="/upload">Upload an app</a> to see how it’s put together</li>
        {loadDemos().slice(0, 4).map((d) => <li key={d.slug}><a href={`/explore/${d.slug}`}>{d.title}</a></li>)}
        <li><a href="/">The front page</a></li>
      </ul>
    </Page>
  );
}
