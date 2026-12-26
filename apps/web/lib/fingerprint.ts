import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

const PIECE = 4 * 1024 * 1024;

/** A file's SHA-256, read a piece at a time: an app can be hundreds of megabytes. Rejects when the file can't be read. */
export async function fingerprint(file: File, { signal, onRead }: { signal?: AbortSignal; onRead?: (loaded: number) => void } = {}): Promise<string> {
  const hash = sha256.create();
  for (let at = 0; at < file.size; at += PIECE) {
    signal?.throwIfAborted();
    hash.update(new Uint8Array(await file.slice(at, at + PIECE).arrayBuffer()));
    onRead?.(Math.min(file.size, at + PIECE));
  }
  signal?.throwIfAborted();
  return bytesToHex(hash.digest());
}
