// Why an upload didn't work, said so a visitor knows what to do next.

export class UploadError extends Error {
  /** The server's status, or null when no answer came back at all. */
  readonly status: number | null;
  /** Analyzing the app on their own computer would get around this. */
  readonly tryLocal: boolean;
  constructor(message: string, status: number | null, tryLocal = false) {
    super(message);
    this.name = 'UploadError';
    this.status = status;
    this.tryLocal = tryLocal;
  }
}

export const OFFLINE = 'The connection dropped. Check your internet and try again.';

/** What the server said, from a JSON body. Anything else (a proxy's error page, an empty body) says nothing. */
export function saidBy(body: string): string {
  try {
    const error = (JSON.parse(body) as { error?: unknown } | null)?.error;
    return typeof error === 'string' ? error : '';
  } catch {
    return '';
  }
}

/** Turns a refusal into words. `said` is the server's own message, which is right but terse. */
export function refusal(status: number, said: string): UploadError {
  const on = (pattern: RegExp) => pattern.test(said);
  if (status === 429) {
    if (on(/^Your daily/u)) return new UploadError('You’ve used today’s uploads from this network. You can upload again tomorrow.', status, true);
    if (on(/hourly/u)) return new UploadError('That’s a lot of uploads in one hour. Try again a little later.', status, true);
    if (on(/monthly/u)) return new UploadError('The site has taken all the uploads it can this month.', status, true);
    return new UploadError('The site has taken all the uploads it can today. Try again tomorrow.', status, true);
  }
  if (on(/security check/iu)) return new UploadError(status === 503 ? 'The security check isn’t answering. Try again in a minute.' : 'The security check didn’t go through. Try again.', status);
  if (on(/busy/iu)) return new UploadError('Lots of people are uploading right now. Try again in a few minutes.', status, true);
  if (status === 409 && on(/already been used|already queued/u)) return new UploadError('The connection dropped partway through, and that upload can’t be picked up again. Sending the file again counts as another upload.', status);
  if (status === 408) return new UploadError('The file took too long to arrive. Try again on a faster connection.', status, true);
  if (status === 403) return new UploadError('Uploads only work from the site’s own address. Open the upload page again and retry.', status);
  if (status >= 500) return new UploadError('Uploads aren’t working right now. Try again in a few minutes.', status, true);
  return new UploadError(said || `The server turned the file down (error ${status}).`, status);
}
