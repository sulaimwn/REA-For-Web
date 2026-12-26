// Who may use an upload server's API from a browser: its own pages, and on the public upload server the main site,
// which has the newest pages and sends files there directly. Everyone else is refused.
import { SITE_URL } from './site.ts';

export interface UploadServer { origin: string; publicUploads?: boolean | undefined }

export const mayUpload = (origin: string | null, { origin: own, publicUploads }: UploadServer): boolean =>
  origin !== null && (origin === own || (publicUploads === true && origin === SITE_URL));

/** What lets the main site read an answer. Tokens travel in headers, never in cookies, so credentials aren't allowed. */
export function sharingHeaders(origin: string | null, server: UploadServer): Record<string, string> {
  if (origin !== SITE_URL || !mayUpload(origin, server)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-REA-Turnstile-Token',
    'Access-Control-Max-Age': '600',
  };
}
