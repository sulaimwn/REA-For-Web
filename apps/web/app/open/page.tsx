import type { Metadata } from 'next';
import { OpenProject } from '../../components/OpenProject';
import { pageMetadata, SITE_NAME } from '../../lib/site';

export const metadata: Metadata = pageMetadata({ title: `Open a map | ${SITE_NAME}`, description: 'Open a map you saved, or one that REA made on your own computer with one command. Your browser reads the file itself. Nothing is uploaded.', path: '/open' });

export default function OpenPage() {
  return <OpenProject />;
}
