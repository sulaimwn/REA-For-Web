// How many uploads are left, and whether the upload server takes them from this page.
import type { UploadLimits } from '@rea-studio/pipeline/contracts';

/** Long enough for a phone on a bad connection. After that the page goes on without an answer. */
const PATIENCE_MS = 8000;

/** Null when the server didn't answer in a way this page can read: it's down, or a release from before it allowed that. */
export async function askLimits(api: string, signal: AbortSignal): Promise<UploadLimits | null> {
  const give = new AbortController();
  const stop = () => give.abort();
  const timer = setTimeout(stop, PATIENCE_MS);
  signal.addEventListener('abort', stop, { once: true });
  try {
    const response = await fetch(`${api}/api/uploads`, { signal: give.signal, cache: 'no-store', credentials: 'omit' });
    if (!response.ok) return null;
    const said = await response.json() as Partial<UploadLimits>;
    const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const by = (['hour', 'network', 'site', 'month'] as const).find((b) => b === said.by);
    return { perDay: number(said.perDay), left: number(said.left), ...(by ? { by } : {}), siteKey: typeof said.siteKey === 'string' ? said.siteKey : null };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

/** Uploads are counted per day in UTC. This is when that day ends, in the visitor's own time. */
export function resetTime(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** How many are left, by whichever count runs out first. An older server doesn't say which that is. */
export function limitWords({ perDay, left, by }: UploadLimits): string | null {
  if (perDay === null || left === null) return null;
  const again = `At ${resetTime()} the day starts over.`;
  if (left === 0) {
    switch (by) {
      case 'hour': return 'This network has sent a lot of uploads in one hour. Try again a little later.';
      case 'network': return `No uploads are left on this network today. People on the same Wi-Fi or mobile carrier share them. ${again}`;
      case 'site': return `The site has taken all the uploads it can today. ${again}`;
      case 'month': return 'The site has taken all the uploads it can this month. They start again on the 1st.';
      default: return `No uploads are left for now. This network and the whole site each get a limited number. ${again}`;
    }
  }
  if (by === 'site' || by === 'month') return `The site can take ${left === 1 ? 'one more upload' : `${left} more uploads`} ${by === 'site' ? 'today' : 'this month'}. Cancelled and failed ones count too.`;
  return `This network gets ${perDay} uploads a day, and ${left >= perDay ? 'none are used yet' : left === 1 ? 'one is left' : `${left} are left`}. Cancelled and failed ones count too.`;
}
