import type { Metadata } from 'next';

export const SITE_URL = 'https://reaforweb.com';
export const SITE_NAME = 'REA for Web';
export const REPO_URL = 'https://github.com/sulaimwn/REA-For-Web';
export const SITE_DESCRIPTION = 'Hand it a desktop or Android app and get a map of its parts: what talks to what, and the line of code behind every claim. The app is only read, never run.';

/**
 * For the layout's `icons`. The files sit in public/, which Cloudflare serves by itself. Icon files in app/ would run
 * the Worker on every page view. The .ico says 32x32 so that browsers that can draw the SVG prefer it.
 */
export const SITE_ICONS = {
  icon: [{ url: '/favicon.ico', sizes: '32x32' }, { url: '/icon.svg', type: 'image/svg+xml' }],
  apple: '/apple-touch-icon.png',
} satisfies Metadata['icons'];

/** What the front page tells search engines this is: a site with a name, and a free tool. */
export const SITE_JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': `${SITE_URL}/#site`, name: SITE_NAME, url: `${SITE_URL}/` },
    {
      '@type': 'WebApplication', '@id': `${SITE_URL}/#app`, name: SITE_NAME, url: `${SITE_URL}/`, description: SITE_DESCRIPTION,
      image: `${SITE_URL}/og-image.png`, applicationCategory: 'DeveloperApplication', operatingSystem: 'Any',
      isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, sameAs: [REPO_URL],
    },
  ],
};

/**
 * Search results show about 155 characters and cut the rest anywhere. Keeps whole sentences when they fill most of
 * that, otherwise whole words.
 */
export function shorten(text: string, room = 155): string {
  if (text.length <= room) return text;
  const sentences = /^.*[.!?](?=\s)/su.exec(text.slice(0, room + 1))?.[0] ?? '';
  if (sentences.length > room * 0.6) return sentences;
  return `${text.slice(0, room).replace(/\s+\S*$/u, '').replace(/[\s,;:]+$/u, '')}…`;
}

/** The picture a link to a page shows. Examples have one of their own map, drawn by scripts/build-share-images.mjs. */
function shareImage(path: string | undefined, title: string) {
  const example = /^\/explore\/([a-z0-9-]+)$/u.exec(path ?? '')?.[1];
  const file = example
    ? { url: `/projects/${example}.png`, alt: `${title.split(' | ')[0]}: its parts as paper labels on a green cutting mat, with lines between the ones that are joined.` }
    : { url: '/og-image.png', alt: 'The words “See how an app is put together” above a small notes app, its parts laid out as paper labels on a green cutting mat. A yellow line follows a saved note from the page to the main process.' };
  return { ...file, width: 1200, height: 630, type: 'image/png' };
}

interface Page {
  title: string;
  description?: string;
  /** Its address on the site. Leave it out for pages without one of their own, like the 404 page. */
  path?: string;
  /** False keeps the page out of search engines. */
  index?: boolean;
}

/**
 * Everything a page tells search engines and link previews. Next replaces a parent's alternates, openGraph and
 * twitter objects instead of merging them, so every page builds the full set here. A page that sets no alternates
 * would inherit the front page's address as its own.
 */
export function pageMetadata({ title, description = SITE_DESCRIPTION, path, index = true }: Page): Metadata {
  const words = { title, description: shorten(description) };
  const images = [shareImage(path, title)];
  return {
    ...words,
    alternates: path && index ? { canonical: path } : {},
    ...(index ? {} : { robots: { index: false } }),
    openGraph: { ...words, ...(path ? { url: path } : {}), siteName: SITE_NAME, type: 'website', images },
    twitter: { ...words, card: 'summary_large_image', images },
  };
}
