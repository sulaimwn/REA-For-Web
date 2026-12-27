import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DemoExplorer } from '../../../components/explorer/DemoExplorer';
import { loadDemos } from '../../../lib/demos';
import { readExampleFile } from '../../../lib/example-file';
import type { Preview } from '../../../lib/preview';
import { pageMetadata, SITE_NAME } from '../../../lib/site';

type Params = { slug: string };

// Only the examples known at build time exist; unknown slugs 404 without rendering on the server.
export const dynamicParams = false;

export function generateStaticParams(): Params[] {
  return loadDemos().map((d) => ({ slug: d.slug }));
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slug } = await params;
  const demo = loadDemos().find((d) => d.slug === slug);
  if (!demo) return {};
  return pageMetadata({ title: `How ${demo.title} is put together | ${SITE_NAME}`, description: `${demo.blurb} ${demo.summary}`, path: `/explore/${slug}` });
}

export default async function ExplorePage({ params }: { params: Promise<Params> }) {
  const { slug } = await params;
  const demo = loadDemos().find((d) => d.slug === slug);
  if (!demo) notFound();
  // Read while the page is built, never per visit.
  const file = await readExampleFile(`${slug}.preview.json`);
  if (!file) throw new Error(`No preview for ${slug}. Run npm run demo-data.`);
  const preview = JSON.parse(file) as Preview;
  return <DemoExplorer key={slug} demo={{ slug, title: demo.title, what: demo.what, source: demo.source, license: demo.license, sample: demo.sample, since: demo.since }} preview={preview} />;
}
