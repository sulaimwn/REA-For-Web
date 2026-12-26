import type { Metadata } from 'next';

export const SITE_URL = 'https://reaforweb.com';
export const SITE_NAME = 'REA for Web';
export const SITE_DESCRIPTION = 'Hand it a desktop program or an Android app and see how it’s put together: a map of its parts, what talks to what, and the line of code behind every claim. The app is only read, never run.';

const SHARE_IMAGE = { url: '/og-image.png', width: 1200, height: 630, alt: 'The parts of a small notes app laid out on a green cutting mat, with yellow lines following a message from the page to the main process.' };

/**
 * Everything a page tells search engines and link previews. Next replaces a parent's openGraph and twitter objects
 * instead of merging them, so every page builds the full set here.
 */
export function pageMetadata({ title, description = SITE_DESCRIPTION, path }: { title: string; description?: string; path: string }): Metadata {
  return {
    title, description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, siteName: SITE_NAME, type: 'website', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_IMAGE] },
  };
}
