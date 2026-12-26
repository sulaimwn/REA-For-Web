import type { MetadataRoute } from 'next';
import { SITE_URL } from '../lib/site';

/** Results in /jobs/ aren't listed here: a search engine has to open one to be told not to keep it. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/', disallow: '/api/' }, sitemap: `${SITE_URL}/sitemap.xml` };
}
