import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Page } from '../../components/site/Chrome';
import { WhereToFind } from '../../components/site/WhereToFind';
import { UploadForm } from '../../components/UploadForm';
import { pageMetadata, SITE_NAME } from '../../lib/site';
import { uploadLocation } from '../../lib/upload-location';
import { publicUploadSiteKey } from '../../lib/uploads-server';

// Where uploads go is decided by the running service, not when the site is built.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = pageMetadata({ title: `Upload an app | ${SITE_NAME}`, path: '/upload' });

export default function UploadPage() {
  const location = uploadLocation();
  // Uploads live on their own site. Go straight there rather than asking for a second click.
  if (location && location !== '/upload') redirect(location);
  return (
    <Page here="upload">
      <h1>Upload an app</h1>
      {location ? (
        <>
          <p className="page__lead">Pick one program file and get a map of what’s inside. It’s only read, never run.</p>
          <UploadForm publicSiteKey={publicUploadSiteKey()} />
        </>
      ) : (
        <p className="page__lead">Uploads are closed on this copy of the site. You can still <a href="/open">analyze an app on your own computer and open its map here</a>.</p>
      )}
      <WhereToFind />
    </Page>
  );
}
