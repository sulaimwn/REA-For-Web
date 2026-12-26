import type { Metadata } from 'next';
import { UploadJob } from '../../../components/UploadJob';
import { uploadApi } from '../../../lib/upload-location';

// Results are private to the tab that uploaded them, so there's nothing here for a search engine.
export const metadata: Metadata = { title: 'Your app | REA for Web', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <UploadJob key={id} id={id} api={uploadApi() ?? ''} />;
}
