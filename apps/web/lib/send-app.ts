// Sends a picked file and gets its analysis started.
//
// A visitor gets a few uploads a day, and the answer to any request can be lost on a bad connection. So before
// anything is sent twice, the server is asked whether it already arrived.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { UploadTicket } from '@rea-studio/pipeline/contracts';
import { OFFLINE, refusal, saidBy, UploadError } from './upload-error.ts';
import { uploadFile } from './upload-file.ts';

export type SendStage = 'check' | 'send' | 'start';
const PIECE = 4 * 1024 * 1024;

export interface Sending {
  /** The upload server's address; empty when it's this site. */
  api?: string;
  file: File;
  signal: AbortSignal;
  /** Runs the site's security check, where it has one, and gives its single-use token. */
  challenge?: (() => Promise<string>) | undefined;
  onStage: (stage: SendStage, loaded: number) => void;
  /** The upload has an id. Called before any bytes are sent. */
  onTicket: (ticket: UploadTicket) => void;
  /** Replaced in tests. */
  put?: typeof uploadFile;
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}

/** The server takes names up to 200 characters. The ending has to survive: it says what kind of file this is. */
const shortName = (name: string) => (name.length <= 200 ? name : `${name.slice(0, 180)}${/\.[^.]{1,8}$/u.exec(name)?.[0] ?? ''}`);

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
  signal.addEventListener('abort', stop, { once: true });
});

async function fingerprint(file: File, signal: AbortSignal, onRead: (loaded: number) => void): Promise<string> {
  const hash = sha256.create();
  for (let at = 0; at < file.size; at += PIECE) {
    signal.throwIfAborted();
    let piece: ArrayBuffer;
    try {
      piece = await file.slice(at, at + PIECE).arrayBuffer();
    } catch {
      throw new UploadError('Your browser couldn’t read the file. It may have been moved, changed or locked by the app: copy it somewhere else and pick the copy.', null);
    }
    hash.update(new Uint8Array(piece));
    onRead(Math.min(file.size, at + PIECE));
  }
  signal.throwIfAborted();
  return bytesToHex(hash.digest());
}

async function askForTicket(api: string, body: object, token: string | undefined, signal: AbortSignal): Promise<UploadTicket> {
  let response: Response;
  try {
    response = await fetch(`${api}/api/uploads`, {
      method: 'POST', signal, body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token ? { 'X-REA-Turnstile-Token': token } : {}) },
    });
  } catch {
    signal.throwIfAborted();
    throw new UploadError(OFFLINE, null);
  }
  const text = await response.text();
  if (!response.ok) throw refusal(response.status, saidBy(text));
  try {
    return JSON.parse(text) as UploadTicket;
  } catch {
    throw refusal(502, '');
  }
}

/**
 * Asks the server to start on an upload. It starts each one once, however often it's asked.
 * `missing`: the file isn't there in full. `unknown`: no clear answer, so it may well have started.
 */
export async function startAnalysis(api: string, jobId: string, jobToken: string, signal: AbortSignal, tries = 5, wait = pause): Promise<'started' | 'missing' | 'unknown'> {
  for (let i = 0; i < tries; i++) {
    if (i > 0) await wait(1000 * 2 ** (i - 1), signal);
    let response: Response;
    try {
      response = await fetch(`${api}/api/uploads/${jobId}/complete`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jobToken}` } });
    } catch {
      signal.throwIfAborted();
      continue;
    }
    if (response.ok) return 'started';
    const said = saidBy(await response.text().catch(() => ''));
    if (response.status === 409 && /not finished/u.test(said)) return 'missing';
    if (response.status < 500 && response.status !== 409) throw refusal(response.status, said);
  }
  return 'unknown';
}

/** Resolves with the job's id once its analysis has started, or very probably has. */
export async function sendApp({ api = '', file, signal, challenge, onStage, onTicket, put = uploadFile, wait = pause }: Sending): Promise<string> {
  onStage('check', 0);
  const digest = await fingerprint(file, signal, (loaded) => onStage('check', loaded));
  const token = await challenge?.();
  signal.throwIfAborted();
  const ticket = await askForTicket(api, { name: shortName(file.name), bytes: file.size, sha256: digest }, token, signal);
  onTicket(ticket);
  for (let attempt = 1; ; attempt++) {
    onStage('send', 0);
    try {
      await put(ticket.uploadUrl, ticket.headers, file, signal, (loaded) => onStage('send', loaded));
      break;
    } catch (error) {
      signal.throwIfAborted();
      // Perhaps everything arrived and only the answer was lost.
      if (await startAnalysis(api, ticket.jobId, ticket.jobToken, signal, 1, wait) === 'started') return ticket.jobId;
      // The same link still works if the server never saw the first try. If it did, it says so and we stop.
      if (attempt > 1 || !(error instanceof UploadError) || error.status !== null) throw error;
    }
  }
  onStage('start', file.size);
  if (await startAnalysis(api, ticket.jobId, ticket.jobToken, signal, 5, wait) === 'missing')
    throw new UploadError('The file didn’t arrive in full. Sending it again counts as another upload.', 409);
  return ticket.jobId;
}
