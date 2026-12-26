import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Page } from '../../components/site/Chrome';
import { WhereToFind } from '../../components/site/WhereToFind';
import { UploadForm } from '../../components/UploadForm';
import { pageMetadata, SITE_NAME, SITE_URL } from '../../lib/site';
import { uploadApi } from '../../lib/upload-location';
import { publicUploadSiteKey } from '../../lib/uploads-server';

// Where uploads go is decided by the running service, not when the site is built.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = pageMetadata({ title: `Upload an app | ${SITE_NAME}`, description: 'Hand over an app from your computer or phone and get a map of what’s inside. Your browser finds the right file first. It’s only read, never run.', path: '/upload' });

export default async function UploadPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const api = uploadApi();
  // The public upload server also runs a copy of this site. People start on the main one, which has the newest pages
  // and sends files over itself. "?here" is the way in when it can't.
  if (api === '' && process.env.PIPELINE_PUBLIC_UPLOADS === '1' && (await searchParams)['here'] === undefined) redirect(`${SITE_URL}/upload`);
  return (
    <Page here="upload">
      <h1>Upload an app</h1>
      {api === undefined ? (
        <p className="page__lead">Uploads are closed on this copy of the site. You can still <a href="/open">analyze an app on your own computer and open its map here</a>.</p>
      ) : (
        <>
          <p className="page__lead">Hand over one app and get a map of what’s inside. It’s only read, never run.</p>
          <UploadForm api={api} publicSiteKey={publicUploadSiteKey()} />
        </>
      )}
      <WhereToFind userAgent={(await headers()).get('user-agent') ?? ''} />
    </Page>
  );
}
