import type { Metadata } from 'next';
import { UploadJob } from '../../../components/UploadJob';
import { pageMetadata, SITE_NAME } from '../../../lib/site';
import { uploadApi } from '../../../lib/upload-location';

// Results are private to the tab that uploaded them, so there's nothing here for a search engine.
export const metadata: Metadata = pageMetadata({ title: `Your app | ${SITE_NAME}`, index: false });
export const dynamic = 'force-dynamic';

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <UploadJob key={id} id={id} api={uploadApi() ?? ''} />;
}
