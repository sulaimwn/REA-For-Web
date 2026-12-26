// Who may use this server's upload API from a browser: its own pages, and on the public upload server the main site,
// which has the newest pages and sends files here directly. Everyone else is refused, as before.
import { SITE_URL } from './site';
import { uploads } from './uploads-server';

export function mayUpload(origin: string | null): boolean {
  const { config } = uploads();
  return origin !== null && (origin === config.origin || (config.publicUploads === true && origin === SITE_URL));
}

/** Lets the main site read an answer. Tokens travel in headers, never cookies, so no credentials are allowed. */
export function shared(request: Request, response: Response): Response {
  const origin = request.headers.get('Origin');
  response.headers.append('Vary', 'Origin');
  if (origin === SITE_URL && mayUpload(origin)) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-REA-Turnstile-Token');
    response.headers.set('Access-Control-Max-Age', '600');
  }
  return response;
}

/** The browser's question before a cross-site request. */
export function preflight(request: Request): Response {
  try {
    return shared(request, new Response(null, { status: 204 }));
  } catch {
    return new Response(null, { status: 503 }); // uploads aren't set up on this server
  }
}
