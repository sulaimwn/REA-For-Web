import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { MapApp } from '../../components/MapApp';
import { WhereToFind } from '../../components/site/WhereToFind';
import { pageMetadata, SITE_NAME, SITE_URL } from '../../lib/site';
import { uploadApi } from '../../lib/upload-location';
import { publicUploadSiteKey } from '../../lib/uploads-server';

// Where uploads go is decided by the running service, not when the site is built.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = pageMetadata({ title: `Map an app | ${SITE_NAME}`, description: 'Drop an app for Windows, Mac, Linux or Android, or its installer, and see what’s inside. Your browser reads it in seconds. It isn’t uploaded, installed or run.', path: '/upload' });

export default async function UploadPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const api = uploadApi();
  // The public upload server also runs a copy of this site. People start on the main one, which has the newest pages
  // and sends files over itself. "?here" is the way in when it can't.
  if (api === '' && process.env.PIPELINE_PUBLIC_UPLOADS === '1' && (await searchParams)['here'] === undefined) redirect(`${SITE_URL}/upload`);
  const userAgent = (await headers()).get('user-agent') ?? '';
  const isApple = /iPhone|iPad|iPod/u.test(userAgent);
  const isPhone = isApple || /Android/u.test(userAgent);
  return (
    <MapApp here="upload" api={api ?? null} publicSiteKey={publicUploadSiteKey()} isPhone={isPhone} isApple={isApple} heading={
      <>
        <h1>Map an app</h1>
        <p className="page__lead">{isPhone ? 'Pick one' : 'Drop one here'} and see what’s inside. Your browser reads it by itself, in seconds. It isn’t uploaded, installed or run.</p>
        {isApple && <p className="notice">Apps from the App Store can’t be read, here or anywhere else: Apple encrypts them. This page reads apps for Android, Windows, Mac and Linux, if you have the file of one. <a href="/#examples">The examples</a> show what you’d see.</p>}
      </>
    }>
      <WhereToFind userAgent={userAgent} />
    </MapApp>
  );
}
