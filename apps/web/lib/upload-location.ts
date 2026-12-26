/**
 * Where this site's upload API is: `''` for this very server, the upload server's address, or undefined when uploads
 * are closed. Job tokens go only to that address, in a header.
 */
export function uploadApi(env: Record<string, string | undefined> = process.env): string | undefined {
  if (['local', 'r2'].includes(env.PIPELINE_STORAGE ?? '')) return '';
  if (!env.REA_UPLOAD_ORIGIN) return undefined;
  try {
    const url = new URL(env.REA_UPLOAD_ORIGIN);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') return undefined;
    return url.origin;
  } catch { return undefined; }
}
