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

export const metadata: Metadata = pageMetadata({ title: `Map an app | ${SITE_NAME}`, description: 'Drop an app and see what’s inside. Desktop programs are read in your own browser, in seconds, without being uploaded. Android apps are read on our server. Nothing is ever run.', path: '/upload' });

export default async function UploadPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const api = uploadApi();
  // The public upload server also runs a copy of this site. People start on the main one, which has the newest pages
  // and sends files over itself. "?here" is the way in when it can't.
  if (api === '' && process.env.PIPELINE_PUBLIC_UPLOADS === '1' && (await searchParams)['here'] === undefined) redirect(`${SITE_URL}/upload`);
  return (
    <Page here="upload">
      <h1>Map an app</h1>
      <p className="page__lead">Drop one here and see what’s inside. Your browser reads desktop programs by itself, in seconds, and they stay on your computer. Android apps are uploaded and read on our server. Nothing is ever run.</p>
      <UploadForm api={api ?? null} publicSiteKey={publicUploadSiteKey()} />
      <WhereToFind userAgent={(await headers()).get('user-agent') ?? ''} />
    </Page>
  );
}
