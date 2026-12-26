import type { Metadata } from 'next';
import { OpenProject } from '../../components/OpenProject';
import { pageMetadata, SITE_NAME } from '../../lib/site';

export const metadata: Metadata = pageMetadata({ title: `See your app without uploading it | ${SITE_NAME}`, description: 'Analyze an app on your own computer with one command, then open its map here. The file is read by your browser and never leaves your computer.', path: '/open' });

export default function OpenPage() {
  return <OpenProject />;
}
