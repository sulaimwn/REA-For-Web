// What to tell someone when Claude can’t answer. Reads the documented error type, never the raw JSON,
// and never the SDK classes, so the module that shows messages doesn't have to load the SDK.
// Types and texts: platform.claude.com/docs/en/api/errors, read 2026-12-25.
interface ApiErrorLike { status?: number; type?: string | null; requestID?: string | null; error?: { error?: { message?: string; details?: { error_code?: string } | null } } }

const BILLING = 'Your Claude account has no credit for this. Add some under Billing at platform.claude.com, or switch to the free model.';

export function describeAskError(error: unknown): { message: string; retry: boolean; showKeyForm: boolean } {
  const say = (message: string, retry = false, showKeyForm = false) => ({ message, retry, showKeyForm });
  if (!(error instanceof Error)) return say('Something went wrong. Ask again.', true);
  const e = error as Error & ApiErrorLike;
  const detail = e.error?.error?.message ?? '';
  const code = e.error?.error?.details?.error_code;
  if (e.name === 'AbortError' || e.constructor.name === 'APIUserAbortError' || e.message === 'Request was aborted.') return say('');
  switch (e.type ?? (e.status === undefined ? '' : `http_${e.status}`)) {
    case 'authentication_error':
      // Documented prefix: the organization blocks calls made straight from a browser. The key itself is fine.
      if (detail.startsWith('CORS requests are not allowed')) return say('Your organization blocks using its key from a browser, so it can’t be used on this page. Use the free model, or connect this site to Claude with MCP.');
      return say('Claude didn’t accept that key. Check it, or paste a new one.', false, true);
    case 'billing_error': return say(BILLING);
    case 'permission_error': return say('This key isn’t allowed to use that model. Pick another model.');
    case 'not_found_error': return say('That model isn’t available to this key. Pick another model.');
    case 'request_too_large': return say('This conversation has grown too long. Start a new one.');
    case 'rate_limit_error':
      return code === 'enforced_spend_limit_reached' ? say('Your Claude account has reached its spending limit. Raise it at platform.claude.com, or switch to the free model.')
        : say('Claude is getting too many requests from this account. Wait a minute, then ask again.', true);
    case 'overloaded_error': return say('Claude is very busy right now. Ask again in a minute.', true);
    case 'timeout_error': case 'api_error': return say('Claude had a problem on its side. Ask again in a moment.', true);
    case 'invalid_request_error':
      if (/credit balance is too low/iu.test(detail)) return say(BILLING);
      if (/data retention/iu.test(detail)) return say('This model needs data retention turned on in your Claude organization. Pick Claude Sonnet 5.6 or Claude Haiku 5.5 instead.');
      return say(`Claude couldn’t handle this request${e.requestID ? ` (${e.requestID})` : ''}. Start a new conversation and ask again.`);
  }
  if (/Connection error|Failed to fetch|timed out/iu.test(e.message)) return say('Couldn’t reach Claude. Check your connection, or whether a browser extension blocks api.anthropic.com.', true);
  if (e.status !== undefined) return say(`Claude returned an error (${e.status}). Ask again in a moment.`, true);
  return say(e.message, true);
}
