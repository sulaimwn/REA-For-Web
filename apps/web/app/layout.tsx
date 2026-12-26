import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
// Self-hosted, open-source type (OFL). See the notes at the top of styles/base.css.
import '@fontsource-variable/sofia-sans/wght.css';
import '@fontsource/iosevka/400.css';
import '@fontsource/iosevka/600.css';
import './styles/base.css';
import './styles/mat.css';
import './styles/explorer.css';
import './styles/site.css';
import { Jumps } from '../components/Jumps';
import { pageMetadata, SITE_ICONS, SITE_NAME, SITE_URL } from '../lib/site';
import { THEME_SCRIPT } from '../lib/theme';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  icons: SITE_ICONS,
  ...pageMetadata({ title: `${SITE_NAME}: see how an app is put together`, path: '/' }),
};

export const viewport: Viewport = {
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#ffffff' }, { media: '(prefers-color-scheme: dark)', color: '#111715' }],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The theme script sets data-theme before React starts, so the server's markup can't match it.
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body>{children}<Jumps /></body>
    </html>
  );
}
