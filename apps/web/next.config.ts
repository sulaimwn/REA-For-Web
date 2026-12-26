import type { NextConfig } from 'next';
import { fileURLToPath } from 'node:url';

const SITE = 'https://reaforweb.com';
/**
 * The upload server. The running site reads its address from REA_UPLOAD_ORIGIN in wrangler.jsonc. This file is read
 * when the site is built, so a copy of the site with its own upload server sets the variable for the build too.
 */
const UPLOADS = new URL(process.env.REA_UPLOAD_ORIGIN || 'https://uploads.reaforweb.com').origin;
/** `next dev` runs its own code with eval and reloads pages over a websocket. The policy allows both only then. */
const dev = process.env.NODE_ENV === 'development';

/**
 * What a page may load and talk to.
 *
 * A visitor's own Claude key lives in their browser, so connect-src matters most: a script that got into a page
 * can't quietly send the key to a server of its own. (It could still take the visitor there. No policy stops that.)
 * Claude's address is given down to its path, because the same host also keeps files for whoever's key is used.
 * - 'unsafe-inline' scripts: the theme script, and the data Next writes into every page. The stricter way, a nonce,
 *   would mean drawing each page again for every visit.
 * - static.cloudflareinsights.com: Cloudflare's visit counter. Cloudflare adds it to our pages by itself.
 * - challenges.cloudflare.com: the check on the upload form that a visitor is a person.
 * - the upload server: people's files go there straight from the upload page, and their maps come back from it.
 * - https://reaforweb.com: free questions asked on the upload server's own pages or a local copy. Only the main site
 *   can answer them.
 * With PIPELINE_STORAGE=r2, files go to https://<bucket>.<account>.r2.cloudflarestorage.com: add that to connect-src.
 */
const POLICY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://challenges.cloudflare.com${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self' https://api.anthropic.com/v1/messages ${UPLOADS}/api/ ${SITE}/api/ask/free${dev ? ' ws:' : ''}`,
  'frame-src https://challenges.cloudflare.com',
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** For the thread that reads an app in the visitor's browser (lib/read-here.ts). It can load its own scripts and nothing else, so nothing it reads can be sent anywhere. */
const READER_POLICY = "default-src 'none'; script-src 'self'";

/** How Cloudflare says that a visitor came over plain http. Either header is enough. */
const PLAIN_HTTP = [
  { type: 'header' as const, key: 'x-forwarded-proto', value: 'http' },
  { type: 'header' as const, key: 'cf-visitor', value: '.*"scheme":"http".*' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The site has no pictures to resize, so it has no address that resizes them for anyone who asks.
  images: { unoptimized: true },
  // For pages and the API, on Cloudflare and on the upload host. Files that Cloudflare serves without running the
  // site (scripts, fonts, pictures, example data) get theirs from public/_headers.
  headers: () => [
    {
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: POLICY },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
        { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
      ],
    },
    { source: '/_next/static/chunks/turbopack-worker-:name', headers: [{ key: 'Content-Security-Policy', value: READER_POLICY }] },
    // Results belong to one browser tab, not to a search engine.
    { source: '/jobs/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex' }] },
  ],
  // One address for the site. Every rule names its host, so the upload site and local copies are left alone.
  redirects: () => [
    { source: '/:path*', has: [{ type: 'host', value: 'www\\.reaforweb\\.com' }], destination: `${SITE}/:path*`, permanent: true },
    ...PLAIN_HTTP.map((sign) => ({ source: '/:path*', has: [{ type: 'host' as const, value: 'reaforweb\\.com' }, sign], destination: `${SITE}/:path*`, permanent: true })),
  ],
  // The upload host runs Next's own server (deploy/linux/Dockerfile.web). For Cloudflare, OpenNext does the packing.
  ...(process.env.REA_NODE_DEPLOY === '1' ? { output: 'standalone', outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)) } : {}),
};

export default nextConfig;
