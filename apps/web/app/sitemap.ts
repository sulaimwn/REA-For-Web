import type { MetadataRoute } from 'next';
import { loadDemos } from '../lib/demos';
import { SITE_URL } from '../lib/site';

export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/upload', '/open', ...loadDemos().map((d) => `/explore/${d.slug}`)].map((path) => ({ url: `${SITE_URL}${path}` }));
}
