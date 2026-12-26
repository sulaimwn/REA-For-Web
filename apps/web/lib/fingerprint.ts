const PIECE = 4 * 1024 * 1024;
/** The browser's own digest is many times as fast, but wants the whole file in memory. */
const AT_ONCE = 128 * 1024 * 1024;
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** A file's SHA-256. An app can be hundreds of megabytes, so a big one is read a piece at a time. Rejects when the file can't be read. */
export async function fingerprint(file: File, { signal, onRead }: { signal?: AbortSignal; onRead?: (loaded: number) => void } = {}): Promise<string> {
  // Pages on plain http have no digest of the browser's.
  if (file.size <= AT_ONCE && globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    signal?.throwIfAborted();
    onRead?.(file.size);
    return hex(new Uint8Array(digest));
  }
  const { sha256 } = await import('@noble/hashes/sha2.js');
  const hash = sha256.create();
  for (let at = 0; at < file.size; at += PIECE) {
    signal?.throwIfAborted();
    hash.update(new Uint8Array(await file.slice(at, at + PIECE).arrayBuffer()));
    onRead?.(Math.min(file.size, at + PIECE));
  }
  signal?.throwIfAborted();
  return hex(hash.digest());
}
